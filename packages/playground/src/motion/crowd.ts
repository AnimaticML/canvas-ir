// Everyone in the camera's view but the first person: each drawn as their own mannequin, in a colour of their own,
// beside the first. Live, each is solved on their own as they are seen; replayed, from the take (solve-people.ts).
import type { Scene } from "@babylonjs/core/scene";
import { Solver } from "@canvas-ir/motion";
import type { Body, CameraInfo, PersonFrame, SolveOptions, Vec3 } from "@canvas-ir/motion";
import { Character } from "./character";
import { meanRoot } from "./framing";
import type { CharacterSpec } from "./character";

/** Each other person's colour, in turn. */
const COLOURS = [
  [0.25, 0.6, 0.95],
  [0.95, 0.55, 0.2],
  [0.3, 0.75, 0.4],
  [0.85, 0.35, 0.65],
] as const;

/** The options for someone else: the height given is the first person's. */
const theirs = (options: SolveOptions): SolveOptions => {
  const copy = { ...options };
  delete copy.height;
  return copy;
};

interface Someone {
  readonly solver: Solver | null;
  body: Body | null;
  figure: Character | null;
  gone: boolean;
}

export class Crowd {
  private readonly people = new Map<number, Someone>();

  private made = 0;

  /** Each person's bodies over the take being replayed, by id. */
  private replayed = new Map<number, readonly Body[]>();

  constructor(
    private readonly scene: Scene,
    private readonly spec: CharacterSpec,
  ) {}

  /** Solves each other person in this frame, and drops those no longer in it. */
  solve(seen: readonly PersonFrame[], camera: CameraInfo, options: () => SolveOptions): void {
    for (const [id, someone] of this.people) {
      if (!seen.some((person) => person.id === id)) {
        this.drop(id, someone);
      }
    }
    for (const { id, frame } of seen) {
      const someone = this.people.get(id) ?? this.added(id, new Solver(theirs(options())));
      someone.body = someone.solver?.solve(frame, camera) ?? null;
    }
  }

  /** Draws everyone solved, or no one. */
  show(shown: boolean): void {
    for (const { body, figure } of this.people.values()) {
      const root = body?.seen ? body.root : null;
      figure?.show(shown && root ? body : null, root ?? { x: 0, y: 0, z: 0 });
    }
  }

  /** Forgets everyone, and holds these people's bodies over a take to replay. */
  replay(bodies: ReadonlyMap<number, readonly Body[]>): void {
    this.clear();
    this.replayed = new Map(bodies);
    for (const id of bodies.keys()) {
      this.added(id, null);
    }
  }

  /** Puts each replayed person as they were at frame `index` of the take. */
  at(index: number): void {
    for (const [id, someone] of this.people) {
      someone.body = this.replayed.get(id)?.[index] ?? null;
    }
  }

  /** The replayed people's bodies over the take, in the order first seen. */
  takeBodies(): (readonly Body[])[] {
    return [...this.replayed.entries()]
      .sort(([first], [second]) => first - second)
      .map(([, bodies]) => bodies);
  }

  /** Where each other person is: live, where they are now; replayed, where they were on average over the take. */
  where(): Vec3[] {
    if (this.replayed.size) {
      return [...this.replayed.values()].flatMap((bodies) => meanRoot(bodies) ?? []);
    }
    return [...this.people.values()].flatMap(({ body }) =>
      body?.seen && body.root ? [body.root] : [],
    );
  }

  /** How many other people there are. */
  get size(): number {
    return this.people.size;
  }

  /** Forgets everyone. */
  clear(): void {
    this.replayed = new Map();
    for (const [id, someone] of this.people) {
      this.drop(id, someone);
    }
  }

  private added(id: number, solver: Solver | null): Someone {
    const someone: Someone = { solver, body: null, figure: null, gone: false };
    const [red, green, blue] = COLOURS[this.made++ % COLOURS.length] ?? COLOURS[0];
    Character.load(this.scene, this.spec).then(
      (figure) => {
        figure.tint(red, green, blue);
        if (someone.gone) {
          figure.dispose();
        } else {
          someone.figure = figure;
        }
      },
      (error: unknown) => {
        console.error("another person's mannequin didn't load", error);
      },
    );
    this.people.set(id, someone);
    return someone;
  }

  private drop(id: number, someone: Someone): void {
    someone.gone = true;
    someone.figure?.dispose();
    this.people.delete(id);
  }
}
