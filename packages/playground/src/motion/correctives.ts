// The mannequin's corrective shapes, evaluated as Blender's drivers would: glTF keeps the shapes but not the drivers,
// so mannequin.correctives.json carries each driver's expression and what its variables read, and this works the
// weights out from the posed bones. An angle variable is a bone's turn from its rest, in its own frame, as the X of
// an XYZ Euler; a property variable is another driver's result, or a control the caller sets (seatedSupport).
// Expressions are parsed by a small grammar of their own (numbers, names, + - * / **, min, max), never run as code.

export interface Quat {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly w: number;
}

interface Target {
  readonly bone: string;
  readonly property: string;
  readonly transform: string;
}

interface Driver {
  readonly expression: string;
  readonly variables: readonly { readonly name: string; readonly targets: readonly Target[] }[];
}

export interface CorrectiveSpec {
  readonly morphs: Readonly<Record<string, Driver>>;
  readonly intermediate_properties?: Readonly<Record<string, Driver>>;
}

type Expression = (values: ReadonlyMap<string, number>) => number;

const TOKEN = /\s*(\d+\.?\d*(?:e[+-]?\d+)?|\.\d+|\*\*|[A-Za-z_]\w*|[-+*/(),])/gy;

const tokens = (text: string): string[] => {
  const out: string[] = [];
  let read = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(text); match; match = TOKEN.exec(text)) {
    out.push(match[1] ?? "");
    read = TOKEN.lastIndex;
  }
  if (text.slice(read).trim() !== "") {
    throw new Error(`Cannot read "${text}" past ${String(read)}`);
  }
  return out;
};

const FUNCTIONS: Readonly<Record<string, (first: number, second: number) => number>> = {
  min: Math.min,
  max: Math.max,
};

interface Operator {
  readonly power: number;
  /** Whether a run of it groups from the right, as ** does. */
  readonly right?: boolean;
  readonly run: (left: number, right: number) => number;
}

const BINARY: Readonly<Record<string, Operator>> = {
  "+": { power: 1, run: (left, right) => left + right },
  "-": { power: 1, run: (left, right) => left - right },
  "*": { power: 2, run: (left, right) => left * right },
  "/": { power: 2, run: (left, right) => left / right },
  "**": { power: 4, right: true, run: (left, right) => left ** right },
};

/** Reads one expression by precedence climbing: ** binds tightest and to the right, then unary minus, then * and /. */
class Parser {
  private at = 0;

  private readonly list: string[];

  constructor(private readonly text: string) {
    this.list = tokens(text);
  }

  parse(): Expression {
    const result = this.expression(0);
    if (this.at !== this.list.length) {
      throw new Error(`Unexpected "${String(this.list[this.at])}" in "${this.text}"`);
    }
    return result;
  }

  private take(want?: string): string {
    const token = this.list[this.at++];
    if (token === undefined || (want !== undefined && token !== want)) {
      throw new Error(`Expected ${want ?? "more"} in "${this.text}"`);
    }
    return token;
  }

  private call(name: string): Expression {
    const run = FUNCTIONS[name];
    if (!run) {
      throw new Error(`Unknown function ${name} in "${this.text}"`);
    }
    this.take("(");
    const first = this.expression(0);
    this.take(",");
    const second = this.expression(0);
    this.take(")");
    return (values) => run(first(values), second(values));
  }

  private atom(): Expression {
    const token = this.take();
    if (token === "(") {
      const inner = this.expression(0);
      this.take(")");
      return inner;
    }
    if (token === "-") {
      const inner = this.expression(3);
      return (values) => -inner(values);
    }
    if (/^[\d.]/.test(token)) {
      const value = Number(token);
      return () => value;
    }
    if (this.list[this.at] === "(") {
      return this.call(token);
    }
    return (values) => values.get(token) ?? 0;
  }

  private expression(floor: number): Expression {
    let left = this.atom();
    for (let op = this.next(); op && op.power > floor; op = this.next()) {
      this.at += 1;
      const right = this.expression(op.right ? op.power - 1 : op.power);
      const before = left;
      const run = op.run;
      left = (values) => run(before(values), right(values));
    }
    return left;
  }

  private next() {
    return BINARY[this.list[this.at] ?? ""];
  }
}

/** Parses an expression of a driver into a function of its variables. */
export const parseExpression = (text: string): Expression => new Parser(text).parse();

/** The X of the XYZ Euler of a bone's turn from `rest` to `now`, both relative to its parent, in radians. */
export const localX = (rest: Quat, now: Quat): number => {
  // delta = conjugate(rest) × now: the turn in the bone's own rest frame.
  const x = rest.w * now.x - rest.x * now.w - rest.y * now.z + rest.z * now.y;
  const y = rest.w * now.y + rest.x * now.z - rest.y * now.w - rest.z * now.x;
  const z = rest.w * now.z - rest.x * now.y + rest.y * now.x - rest.z * now.w;
  const w = rest.w * now.w + rest.x * now.x + rest.y * now.y + rest.z * now.z;
  return Math.atan2(2 * (y * z + w * x), 1 - 2 * (x * x + y * y));
};

const propertyName = (property: string): string => /^\["(.+)"\]$/.exec(property)?.[1] ?? property;

const compile = (driver: Driver) => {
  const unread = driver.variables.find(
    ({ targets }) => targets[0]?.bone && targets[0].transform !== "ROT_X",
  );
  if (unread) {
    throw new Error(
      `Only a bone's ROT_X is read; ${unread.name} wants ${String(unread.targets[0]?.transform)}`,
    );
  }
  return {
    run: parseExpression(driver.expression),
    inputs: driver.variables.map((variable) => ({
      name: variable.name,
      target: variable.targets[0],
    })),
  };
};

export type Compiled = ReturnType<typeof compileCorrectives>;

/** Every driver parsed once, the intermediate properties first since the shapes read them. */
export const compileCorrectives = (spec: CorrectiveSpec) => ({
  properties: Object.entries(spec.intermediate_properties ?? {}).map(
    ([name, driver]) => [propertyName(name), compile(driver)] as const,
  ),
  morphs: Object.entries(spec.morphs).map(([name, driver]) => [name, compile(driver)] as const),
});

/**
 * The weight of each shape, 0 to 1, with `angle(bone)` giving a bone's turn as `localX` does and `controls` the
 * properties nothing else sets.
 */
export const correctiveWeights = (
  compiled: Compiled,
  angle: (bone: string) => number,
  controls: Readonly<Record<string, number>> = {},
): Map<string, number> => {
  const properties = new Map(Object.entries(controls));
  const evaluate = (driver: Compiled["morphs"][number][1]): number => {
    const values = new Map<string, number>();
    for (const { name, target } of driver.inputs) {
      const bone = target?.bone ?? "";
      values.set(
        name,
        bone ? angle(bone) : (properties.get(propertyName(target?.property ?? "")) ?? 0),
      );
    }
    return Math.min(1, Math.max(0, driver.run(values)));
  };
  for (const [name, driver] of compiled.properties) {
    properties.set(name, evaluate(driver));
  }
  return new Map(compiled.morphs.map(([name, driver]) => [name, evaluate(driver)]));
};
