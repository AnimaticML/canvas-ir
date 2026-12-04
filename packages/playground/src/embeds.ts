// HTML and WebGL elements on the board. The drawing holds an embed op where
// each goes; the element sits beneath the canvas and shows through the hole
// the op cuts, so shapes drawn later cover it and shapes drawn earlier don't.
import type { EmbedOp } from "canvas-ir";
import { EMBED_SAMPLE } from "./sample";
import type { Sample } from "./sample";

const at = { x: 40, y: 1340 };

export const embedSample = {
  name: EMBED_SAMPLE,
  draw: (ctx) => {
    // Drawn before the embeds: covered by them where they overlap.
    ctx.beginGroup({ meta: { source: "embeds backdrop" } });
    ctx.fillStyle = "#c4b5fd";
    ctx.beginPath();
    ctx.ellipse(at.x + 300, at.y + 150, 330, 120, -0.08, 0, Math.PI * 2);
    ctx.fill();
    ctx.endGroup();
    const card = (
      title: string,
      x: number,
      y: number,
      w: number,
      h: number,
      content: { type: string; label: string },
    ): void => {
      ctx.beginGroup({ meta: { source: title } });
      ctx.fillStyle = "#1f2937";
      ctx.beginPath();
      ctx.roundRect(x, y, w, h + 28, 8);
      ctx.fill();
      ctx.font = "600 12px system-ui, sans-serif";
      ctx.fillStyle = "#f9fafb";
      ctx.textBaseline = "middle";
      ctx.fillText(`${title}  ·  drag me here`, x + 10, y + 14);
      ctx.embed(x + 4, y + 28, w - 8, h - 4, content);
      ctx.endGroup();
    };
    card("An HTML form", at.x, at.y, 280, 200, { type: "form", label: "A form" });
    ctx.save();
    ctx.translate(at.x + 420, at.y + 140);
    ctx.rotate(0.06);
    card("WebGL", -110, -120, 220, 220, { type: "webgl", label: "A spinning cube" });
    ctx.restore();
    // Drawn after: on top of the elements.
    ctx.beginGroup({ meta: { source: "sticker over the embeds" } });
    ctx.fillStyle = "#f97316";
    ctx.strokeStyle = "#ffffff";
    ctx.lineWidth = 3;
    ctx.beginPath();
    for (let i = 0; i < 16; i++) {
      const r = i % 2 === 0 ? 44 : 30;
      const a = (i * Math.PI) / 8;
      ctx.lineTo(at.x + 262 + r * Math.cos(a), at.y + 210 + r * Math.sin(a));
    }
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.font = "700 13px system-ui, sans-serif";
    ctx.fillStyle = "#ffffff";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText("on top", at.x + 262, at.y + 210);
    ctx.endGroup();
  },
} satisfies Sample;

const form = (): HTMLElement => {
  const el = document.createElement("form");
  el.style.cssText =
    "background:#fff;padding:12px;font:13px system-ui,sans-serif;display:flex;flex-direction:column;gap:8px;border-radius:0 0 6px 6px";
  el.innerHTML = `
    <label>Name <input name="name" placeholder="Type here" style="width:100%"></label>
    <label><input type="checkbox" name="news"> Real checkbox</label>
    <select name="pick"><option>Real select</option><option>Second</option></select>
    <button type="submit">Submit</button>
    <output style="color:#6b7280"></output>`;
  el.addEventListener("submit", (e) => {
    e.preventDefault();
    const data = new FormData(el);
    el.querySelector("output")!.textContent = `Hello, ${String(data.get("name") || "stranger")}`;
  });
  return el;
};

function playWhileVisible(draw: (elapsed: number) => void): (visible: boolean) => void {
  let frame: number | undefined;
  let previous: number | undefined;
  let elapsed = 0;
  const tick = (time: number): void => {
    elapsed += time - (previous ?? time);
    previous = time;
    draw(elapsed);
    frame = requestAnimationFrame(tick);
  };
  return (visible) => {
    if (visible && frame === undefined) {
      frame = requestAnimationFrame(tick);
    }
    if (!visible && frame !== undefined) {
      cancelAnimationFrame(frame);
      frame = undefined;
      previous = undefined;
    }
  };
}

type AnimatedEmbed = HTMLElement & { setVisible?: (visible: boolean) => void };

/** A spinning cube in plain WebGL, with a face per color. */
function cubeRenderer(gl: WebGLRenderingContext): (time: number) => void {
  const shader = (type: number, source: string): WebGLShader => {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, source);
    gl.compileShader(s);
    return s;
  };
  const program = gl.createProgram()!;
  gl.attachShader(
    program,
    shader(
      gl.VERTEX_SHADER,
      "attribute vec3 p; attribute vec3 c; uniform mat4 m; varying vec3 v; void main() { gl_Position = m * vec4(p, 1.0); v = c; }",
    ),
  );
  gl.attachShader(
    program,
    shader(
      gl.FRAGMENT_SHADER,
      "precision mediump float; varying vec3 v; void main() { gl_FragColor = vec4(v, 1.0); }",
    ),
  );
  gl.linkProgram(program);
  gl.useProgram(program);
  const faces: [number[], number[]][] = [
    [
      [0, 0, 1],
      [0.39, 0.4, 0.95],
    ],
    [
      [0, 0, -1],
      [0.98, 0.45, 0.09],
    ],
    [
      [0, 1, 0],
      [0.13, 0.77, 0.37],
    ],
    [
      [0, -1, 0],
      [0.92, 0.7, 0.03],
    ],
    [
      [1, 0, 0],
      [0.93, 0.27, 0.6],
    ],
    [
      [-1, 0, 0],
      [0.05, 0.65, 0.91],
    ],
  ];
  const data: number[] = [];
  for (const [n, color] of faces) {
    // Two axes across the face.
    const u = n[0] !== 0 ? [0, 1, 0] : [1, 0, 0];
    const w = [
      n[1]! * u[2]! - n[2]! * u[1]!,
      n[2]! * u[0]! - n[0]! * u[2]!,
      n[0]! * u[1]! - n[1]! * u[0]!,
    ];
    const corner = (a: number, b: number) =>
      [0, 1, 2].map((i) => 0.5 * (n[i]! + a * u[i]! + b * w[i]!));
    for (const [a, b] of [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      data.push(...corner(a, b), ...color);
    }
  }
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
  const p = gl.getAttribLocation(program, "p");
  const c = gl.getAttribLocation(program, "c");
  gl.enableVertexAttribArray(p);
  gl.enableVertexAttribArray(c);
  gl.vertexAttribPointer(p, 3, gl.FLOAT, false, 24, 0);
  gl.vertexAttribPointer(c, 3, gl.FLOAT, false, 24, 12);
  gl.enable(gl.DEPTH_TEST);
  const m = gl.getUniformLocation(program, "m");
  return (time) => {
    const a = time / 1400;
    const b = time / 2300;
    const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
    // Turn about y, then x: rows of R = Rx(b) Ry(a). Then a little perspective: nearer (larger z) means a smaller w.
    const R = [
      [ca, 0, sa],
      [sb * sa, cb, -sb * ca],
      [-cb * sa, sb, cb * ca],
    ];
    const rows = [
      R[0]!.map((v) => 0.75 * v).concat(0),
      R[1]!.map((v) => 0.75 * v).concat(0),
      R[2]!.map((v) => -0.5 * v).concat(0),
      R[2]!.map((v) => -0.3 * v).concat(1.6),
    ];
    // WebGL takes the matrix column by column.
    const matrix = new Float32Array([0, 1, 2, 3].flatMap((col) => rows.map((row) => row[col]!)));
    gl.uniformMatrix4fv(m, false, matrix);
    gl.clearColor(0.06, 0.09, 0.16, 1);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawArrays(gl.TRIANGLES, 0, 36);
  };
}

function webgl(id: string): HTMLElement {
  const surface = document.createElement("div") as AnimatedEmbed;
  const canvas = document.createElement("canvas");
  canvas.dataset.embedOp = id;
  canvas.width = 424;
  canvas.height = 424;
  canvas.style.background = "#0f172a";
  const status = document.createElement("div");
  status.setAttribute("role", "status");
  status.textContent = "WebGL unavailable";
  status.style.cssText =
    "position:absolute;inset:40% 0 auto;text-align:center;color:#fff;font:14px system-ui,sans-serif";
  status.hidden = true;
  surface.append(canvas, status);
  surface.setVisible = controlCube(canvas, status);
  return surface;
}

function controlCube(
  canvas: HTMLCanvasElement,
  status: HTMLElement,
): (visibility: boolean) => void {
  let draw: ((time: number) => void) | undefined;
  let visible = false;
  let lost = false;
  const play = playWhileVisible((time) => {
    draw?.(time);
  });
  const sync = (): void => {
    if (!visible || lost) {
      play(false);
      return;
    }
    draw ??= initializeCube(canvas, status);
    play(draw !== undefined);
  };
  canvas.addEventListener("webglcontextlost", (event) => {
    event.preventDefault();
    lost = true;
    draw = undefined;
    status.textContent = "WebGL context lost";
    status.hidden = false;
    sync();
  });
  canvas.addEventListener("webglcontextrestored", () => {
    lost = false;
    sync();
  });
  return (visibility) => {
    visible = visibility;
    sync();
  };
}

function initializeCube(canvas: HTMLCanvasElement, status: HTMLElement) {
  const context = canvas.getContext("webgl");
  status.hidden = context !== null;
  if (!context) {
    status.textContent = "WebGL unavailable";
    return undefined;
  }
  return cubeRenderer(context);
}

function embedElement(op: EmbedOp): HTMLElement | null {
  switch (op.content["type"]) {
    case "form":
      return form();
    case "webgl":
      return webgl(op.id);
    default:
      return null;
  }
}

/** The element for an embed op on the board. */
export const createEmbed = (op: EmbedOp): HTMLElement | null => {
  const element = embedElement(op);
  if (element) {
    element.dataset.embedOp = op.id;
  }
  return element;
};

export function setEmbedVisibility(element: HTMLElement, visible: boolean): void {
  (element as AnimatedEmbed).setVisible?.(visible);
}

export function destroyEmbed(element: HTMLElement): void {
  setEmbedVisibility(element, false);
}
