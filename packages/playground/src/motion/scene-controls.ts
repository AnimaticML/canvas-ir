// Save scene and Open scene on the motion lab: the character shown, the take it
// plays and whether the face is driven, as a World file that refers to the
// take by name and digest (scene-file.ts). Saving writes the scene and the take
// beside it; opening takes both files, checks the take, and shows the scene.
import { loadTakeFile, motionSceneSource, readMotionScene, takeFile } from "./scene-file";
import type { Figure, MotionScene } from "./scene-file";

/** What the page gives the controls. */
export interface SceneHost {
  /** The take open now, as its name and its saved text, if any. */
  take(): { readonly name: string; readonly text: string } | null;
  figure(): Figure;
  setFigure(figure: Figure): void;
  readonly height: HTMLInputElement;
  readonly face: HTMLInputElement;
  /** Opens a take from its saved text, with its video when one was chosen. */
  openTake(text: string, video: File | null): void;
  download(blob: Blob, name: string): void;
  /** Says what happened, or why a scene could not be opened. */
  tell(text: string): void;
}

function fileName(name: string): string {
  return name.replace(/[^\w.-]+/g, "-");
}

async function currentScene(host: SceneHost): Promise<{ scene: MotionScene; take?: string }> {
  const height = Number(host.height.value);
  const open = host.take();
  const take = open ? await takeFile(`${fileName(open.name)}.json`, open.text) : undefined;
  const scene: MotionScene = {
    figure: host.figure(),
    ...(height > 0 && { height }),
    ...(take && { motion: { start: 0, rate: 1, loop: true, take } }),
    ...(host.face.checked && { face: { from: take ? "motion" : "camera" } }),
  };
  return { scene, ...(open && { take: open.text }) };
}

async function save(host: SceneHost): Promise<void> {
  const { scene, take } = await currentScene(host);
  const source = motionSceneSource(scene);
  host.download(new Blob([source], { type: "text/plain" }), "motion-scene.world");
  if (scene.motion && take !== undefined) {
    host.download(new Blob([take], { type: "application/json" }), scene.motion.take.uri);
  }
}

function show(host: SceneHost, scene: MotionScene): void {
  host.setFigure(scene.figure);
  host.height.value = scene.height === undefined ? "" : String(scene.height);
  host.height.dispatchEvent(new Event("input"));
  if (host.face.checked !== (scene.face !== undefined)) {
    host.face.checked = scene.face !== undefined;
    host.face.dispatchEvent(new Event("change"));
  }
}

async function open(host: SceneHost, files: readonly File[]): Promise<void> {
  const world = files.find(({ name }) => name.endsWith(".world"));
  if (!world) {
    host.tell("Choose a .world scene, with the take it plays");
    return;
  }
  const scene = readMotionScene(await world.text());
  const take = scene.motion ? await loadTakeFile(scene.motion.take, files) : null;
  if (take !== null) {
    host.openTake(take, files.find(({ type }) => type.startsWith("video/")) ?? null);
  }
  show(host, scene);
  host.tell(`Opened the scene: the ${scene.figure}${take === null ? "" : " playing its take"}`);
}

/** Wires a Save scene button and an Open scene file input to the page. */
export function sceneControls(
  host: SceneHost,
  saveButton: HTMLElement,
  input: HTMLInputElement,
): void {
  saveButton.addEventListener("click", () => {
    void save(host);
  });
  input.addEventListener("change", () => {
    const files = Array.from(input.files ?? []);
    input.value = "";
    open(host, files).catch((error: unknown) => {
      host.tell(error instanceof Error ? error.message : String(error));
    });
  });
}
