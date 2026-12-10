// The motion lab: a camera or a take on the left with what the tracker found drawn over it, the solved body as a
// mannequin in the middle, and on the right what the solver knows: each part's source, the person's proportions, the
// hands, and how a compared take differs. Takes are recorded from the camera, saved and opened again, replayed and
// scrubbed on the timeline, and solved again whenever a setting changes, so one take can be tried many ways.
import { ArcRotateCamera } from "@babylonjs/core/Cameras/arcRotateCamera";
import { UniversalCamera } from "@babylonjs/core/Cameras/universalCamera";
import { Camera } from "@babylonjs/core/Cameras/camera";
import "@babylonjs/core/Culling/ray";
import { Engine } from "@babylonjs/core/Engines/engine";
import { DirectionalLight } from "@babylonjs/core/Lights/directionalLight";
import { HemisphericLight } from "@babylonjs/core/Lights/hemisphericLight";
import { Color4 } from "@babylonjs/core/Maths/math.color";
import { Vector3 } from "@babylonjs/core/Maths/math.vector";
import { CreateGround } from "@babylonjs/core/Meshes/Builders/groundBuilder";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { Scene } from "@babylonjs/core/scene";
import { Surface } from "@canvas-ir/babylon";
import { Components, EventRouter } from "canvas-ir";
import {
  BONES,
  BONE_NAMES,
  Correction,
  SETUPS,
  People,
  Solver,
  boneDifference,
  coverage,
  clipOf,
  duration,
  frameIndexAt,
  imageAt,
  jitter,
  labelsAt,
  lag,
  loadTake,
  projection,
  saveTake,
  solveTake,
  correctedRigs,
  focalOf,
  metCoverage,
  metShare,
  placedCameras,
  refinedRig,
  conjugate,
  levelTurn,
  rotate,
  turnedPlace,
  twoViewTake,
  toBvh,
  toGltfCast,
  solvePeople,
  peopleIn,
  withPeople,
  v,
} from "@canvas-ir/motion";
import type {
  Body,
  Vec3,
  BoneName,
  CameraRig,
  DepthPart,
  Pinhole,
  PlacedCamera,
  Quat,
  RigPeer,
  Frame,
  JointName,
  SetupId,
  SolveOptions,
  Take,
  TakeOther,
  TakeLabel,
  TakeSync,
} from "@canvas-ir/motion";
import { CameraMarks } from "./motion/camera-marks";
import { depthNote } from "./motion/depth-note";
import { characterFaceNote, faceNote } from "./motion/face-note";
import { ObjectPanel } from "./motion/object-panel";
import { Capture } from "./motion/capture";
import { Character, ROBOT, mannequinSpec } from "./motion/character";
import { sceneControls } from "./motion/scene-controls";
import { Crowd } from "./motion/crowd";
import { framing, meanRoot } from "./motion/framing";
import mannequinUrl from "./motion/mannequin.glb" with { type: "file" };
import { Mannequin } from "./motion/mannequin";
import { Overlay, Timeline } from "./motion/views";
import { LiveChart } from "./motion/live-chart";
import { RoomSync } from "./motion/room-sync";
import { AutoSetup } from "./motion/auto-setup";
import { Playback } from "@canvas-ir/toolkit";
// Imported as a file, so the page fetches it only when it is used; TypeScript types it as the JSON regardless.
import correctionUrl from "./motion/correction.json" with { type: "file" };

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;

const sourceSelect = $<HTMLSelectElement>("source");

const setupSelect = $<HTMLSelectElement>("setup");

// Filled now: the live solver is made from the chosen setup before the rest of the page is.
setupSelect.add(new Option("Automatic", "auto"));

for (const s of Object.values(SETUPS)) {
  setupSelect.add(new Option(s.label, s.id));
}

/** Picks the live camera's setup when the setup is left on Automatic. */
let autoSetup = new AutoSetup("user");

/** The setup in use: the one chosen, or the one picked for the camera. */
const setupId = (): SetupId =>
  setupSelect.value === "auto" ? autoSetup.setup : (setupSelect.value as SetupId);

const compareSelect = $<HTMLSelectElement>("compare");

const recordButton = $<HTMLButtonElement>("record");

const info = $<HTMLElement>("info");

const video = $<HTMLVideoElement>("video");

const cameraBox = $<HTMLElement>("camera");

const still = $<HTMLImageElement>("still");

const labelInput = $<HTMLInputElement>("label");

// The 3D view.
const canvas = $<HTMLCanvasElement>("scene");

const engine = new Engine(canvas, true, { stencil: true }, true);

const scene = new Scene(engine);

scene.useRightHandedSystem = true;

scene.clearColor = new Color4(0.93, 0.95, 0.97, 1);

new HemisphericLight("sky", new Vector3(0, 1, 0.3), scene).intensity = 0.8;

const sun = new DirectionalLight("sun", new Vector3(-0.4, -1, -0.6), scene);

sun.intensity = 0.5;

const orbit = new ArcRotateCamera("orbit", Math.PI / 2 + 0.5, 1.2, 4, new Vector3(0, 0, -2), scene);

orbit.lowerRadiusLimit = 0.5;

orbit.upperRadiusLimit = 15;

orbit.wheelDeltaPercentage = 0.02;

orbit.minZ = 0.02;

orbit.attachControl(canvas, true);

const seeing = new UniversalCamera("seeing", new Vector3(0, 0, 0), scene);

seeing.setTarget(new Vector3(0, 0, -1));

seeing.fovMode = Camera.FOVMODE_HORIZONTAL_FIXED;

seeing.minZ = 0.02;

scene.activeCamera = orbit;

// The floor, a grid drawn with CanvasIR on a ground plane, and the camera as a small frustum at the origin.
const floor = CreateGround("floor", { width: 8, height: 8 }, scene);

floor.isPickable = false;

const floorSurface = new Surface(
  { version: 1, ops: [] },
  { mesh: floor, width: 1024, height: 1024, background: "#f8fafc", unlit: false },
);

new Components(floorSurface.scene, new EventRouter(floorSurface.scene), {
  onChange: () => floorSurface.invalidate(),
}).mount({
  id: "grid",
  state: {},
  draw: (ctx) => {
    // A line every 25 cm, darker every meter.
    for (let i = 0; i <= 32; i++) {
      const at = (i / 32) * 1024;
      ctx.strokeStyle = i % 4 === 0 ? "#94a3b8" : "#e2e8f0";
      ctx.lineWidth = i % 4 === 0 ? 3 : 1.5;
      ctx.beginPath();
      ctx.moveTo(at, 0);
      ctx.lineTo(at, 1024);
      ctx.moveTo(0, at);
      ctx.lineTo(1024, at);
      ctx.stroke();
    }
  },
});

floorSurface.draw();

const mannequin = new Mannequin(scene, "a");

// The project's mannequin and the robot, driven by the same body; they load in a moment.
const characters: { mannequin: Character | null; robot: Character | null } = {
  mannequin: null,
  robot: null,
};

for (const [name, spec] of [
  ["mannequin", mannequinSpec(mannequinUrl)],
  ["robot", ROBOT],
] as const) {
  Character.load(scene, spec).then(
    (c) => {
      characters[name] = c;
      c.setEnabled(false);
    },
    (e) => console.error(`the ${name} didn't load`, e),
  );
}

const people = new People();

const crowd = new Crowd(scene, mannequinSpec(mannequinUrl));

let showing = "mannequin" as "mannequin" | "robot" | "rods" | "both";

const ghost = new Mannequin(scene, "b", { ghost: "#7c3aed" });

ghost.setEnabled(false);

// State.
type ViewName = "orbit" | "behind" | "side" | "camera";

const state = {
  take: null as Take | null,
  bodies: [] as Body[],
  videoUrl: null as string | null,
  videoBlob: null as Blob | null,
  takeB: null as Take | null,
  bodiesB: [] as Body[],
  live: false,
  recording: null as Frame[] | null,
  selected: null as JointName | null,
  view: "orbit" as ViewName,
  inferMs: 0,
  liveBody: null as Body | null,
  liveFrame: null as Frame | null,
  /** Labels said while recording, before the take exists. */
  recLabels: [] as TakeLabel[],
  /** Where the recording started on a room's shared clock, when recording with other cameras. */
  recSync: undefined as TakeSync | undefined,
  /** The other cameras the take replayed was calibrated with, as drawn, and their rigs as corrected by hand. */
  peers: [] as RigPeer[],
  rigs: new Map<string, CameraRig>(),
  /** How much of each part of the body more than one camera met: live for the frame, replayed over the take. */
  depth: null as Record<DepthPart, number> | null,
};

/** The learned correction, fetched the first time it's turned on. */
let correction: Correction | undefined;

$("correct").addEventListener("input", async () => {
  correction ??= new Correction(await (await fetch(correctionUrl as unknown as string)).json());
  resolve();
});

const options = (): SolveOptions => {
  const height = Number($<HTMLInputElement>("height").value);
  return {
    setup: setupId(),
    ...(height > 0 ? { height } : {}),
    filter: $<HTMLInputElement>("smooth").checked
      ? {
          minCutoff: Number($<HTMLInputElement>("minCutoff").value),
          beta: Number($<HTMLInputElement>("beta").value),
          dCutoff: 1,
        }
      : false,
    hold: Number($<HTMLInputElement>("hold").value),
    limits: $<HTMLInputElement>("limits").checked,
    balance: $<HTMLInputElement>("balance").checked,
    ...(correction && $<HTMLInputElement>("correct").checked ? { correction } : {}),
  };
};

let liveSolver = new Solver(options());

/** Solves the take (and the compared one) again with the settings as they are. */
const resolve = (): void => {
  for (const id of ["minCutoff", "beta", "hold"]) {
    $<HTMLOutputElement>(`${id}Out`).textContent = $<HTMLInputElement>(id).value;
  }
  liveSolver = new Solver(options());
  if (state.take) {
    state.bodies = solveTake(state.take, { ...options(), rigs: state.rigs });
    crowd.replay(solvePeople(state.take, { ...options(), rigs: state.rigs }));
    state.peers = peersOf(state.take);
    state.depth = depthOver(state.take);
    timeline.setTake(state.bodies, duration(state.take), state.take.labels ?? []);
  }
  const compare = compareSelect.value;
  if (compare === "raw" && state.take) {
    state.takeB = state.take;
    state.bodiesB = solveTake(state.take, { ...options(), filter: false });
  } else if (compare === "file" && state.takeB) {
    state.bodiesB = solveTake(state.takeB, { ...options(), setup: state.takeB.setup });
  } else {
    state.takeB = null;
    state.bodiesB = [];
  }
  ghost.setEnabled(!!state.takeB);
  stats = null;
};

/** The other cameras the take was calibrated with, with the rigs as corrected by hand. */
const peersOf = (take: Take): RigPeer[] =>
  (twoViewTake(take, { height: options().height })?.peers ?? []).map((peer) => ({
    ...peer,
    rig: state.rigs.get(peer.peer) ?? peer.rig,
  }));

/** How much of each part of the body more than one camera met over the take; null with one camera. */
const depthOver = (take: Take): Record<DepthPart, number> | null => {
  const both = state.peers.length
    ? twoViewTake(take, { height: options().height, rigs: state.rigs })
    : null;
  return both ? metCoverage(take.frames, both.frames) : null;
};

// Each camera, where the calibration thinks it stands; dragged in the 3D view, depth is met again from where it was put.
const livePinhole = (): Pinhole => projection(capture.camera(), SETUPS[setupId()]);

const takePinhole = (): Pinhole => {
  const take = state.take;
  return take
    ? projection(take.camera, SETUPS[take.setup])
    : { focalX: focalOf(SETUPS[setupId()].fov), aspect: 9 / 16 };
};

/** Fits the picked camera again from where it was put, live or on the take replayed. */
const refineButton = $<HTMLButtonElement>("refine-camera");

let pickedCamera: string | null = null;

const refineTake = (take: Take, id: string): void => {
  const height = options().height;
  const fitted = state.peers.flatMap((peer) => {
    const rig = id === "" || peer.peer === id ? refinedRig(take, { height }, peer) : null;
    return rig ? [[peer.peer, rig] as const] : [];
  });
  state.rigs = new Map([...state.peers.map((peer) => [peer.peer, peer.rig] as const), ...fitted]);
  resolve();
};

refineButton.addEventListener("click", () => {
  const [id, take] = [pickedCamera, state.take];
  if (id === null) {
    return;
  }
  if (state.live) {
    void room.refine(id);
  } else if (take) {
    refineTake(take, id);
  }
});

const cameraMarks = new CameraMarks(scene, {
  moved: (dragged) => {
    // Dragged in the level view; the rigs are in the camera's own axes.
    const edit = { id: dragged.id, place: turnedPlace(dragged.place, conjugate(turnNow())) };
    if (state.live) {
      room.correct(edit, livePinhole());
    } else if (state.take) {
      state.rigs = correctedRigs(state.peers, takePinhole(), edit);
      resolve();
    }
  },
  picked: (id) => {
    pickedCamera = id;
    refineButton.hidden = id === null;
  },
});

/** The turn that levels the body with the floor, from which way the camera said up was (level.ts). */
const turnNow = (): Quat => levelTurn(state.live ? capture.camera().up : state.take?.camera.up);

const camerasNow = (): PlacedCamera[] =>
  state.live
    ? room.placed(livePinhole(), turnNow())
    : placedCameras(state.take ? state.peers : [], takePinhole(), turnNow());

// The 2D views.
const overlay = new Overlay(
  $<HTMLCanvasElement>("overlay"),
  (joint) => select(joint),
  (point) => {
    objectPanel.clicked(point);
  },
);

// The take's clock (the toolkit's `Playback`): the timeline scrubs and plays it, and a video, when there is one, keeps
// to it: paused and moved when the clock is scrubbed, played from the clock's time when it plays.
const clock = new Playback();

/** A play asked of the video and not yet begun: the clock moves on meanwhile, and isn't asked again. */
let starting = false;

video.addEventListener("playing", () => (starting = false));

clock.onChange((t, playing) => {
  if (state.live || !state.videoUrl) {
    return;
  }
  if (playing && video.paused) {
    if (starting) {
      return;
    }
    starting = true;
    video.currentTime = t / 1000;
    void video.play().catch(() => (starting = false));
  } else if (!playing) {
    starting = false;
    if (!video.paused) {
      video.pause();
    }
    if (Math.abs(video.currentTime * 1000 - t) > 1) {
      video.currentTime = t / 1000;
    }
  }
});

const timeline = new Timeline($<HTMLCanvasElement>("timeline"), clock);

const liveChart = new LiveChart($<HTMLCanvasElement>("live-chart"), clock);

const togglePlay = (): void => {
  if (state.live || !state.take) {
    return;
  }
  clock.toggle();
};

const select = (joint: JointName | null): void => {
  state.selected = joint;
  overlay.show({ selected: joint });
};

/** Opens a take for replay, with its video if there is one. */
const openTake = (take: Take, videoBlob: Blob | null = null): void => {
  stopLive();
  state.take = take;
  state.rigs = new Map();
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
  }
  state.videoBlob = videoBlob;
  state.videoUrl = videoBlob ? URL.createObjectURL(videoBlob) : null;
  video.srcObject = null;
  if (state.videoUrl) {
    video.src = state.videoUrl;
    video.loop = false;
  } else {
    video.removeAttribute("src");
  }
  still.hidden = !!state.videoUrl || !take.images?.length;
  cameraBox.classList.toggle("mirrored", !!take.camera.mirrored);
  setupSelect.value = take.setup;
  clock.load(
    duration(take),
    take.frames.map((f) => f.t),
  );
  clock.play();
  liveChart.show(take.other?.live, duration(take));
  overlay.show({
    image: { width: take.camera.width, height: take.camera.height },
    video: !!state.videoUrl,
    still: !still.hidden,
    visible: 0.5,
    mirrored: !!take.camera.mirrored,
  });
  resolve();
  aimViews();
};

/** The frame with the first person's face, while it is big enough, and the objects found, from the same image. */
const withFace = (own: Frame): Frame => {
  const face = capture.faceOf(own.pose);
  const objects = capture.objectsOf(own);
  return { ...own, ...(face ? { face } : {}), ...(objects ? { objects } : {}) };
};

// The camera.
const capture = new Capture(video, ({ frame: found, ms }) => {
  state.inferMs = state.inferMs * 0.9 + ms * 0.1;
  // The first person in view is the one recorded and shared; anyone else is solved and drawn beside them.
  const [first, ...rest] = people.split(found);
  const frame = withPeople(withFace(first?.frame ?? found), rest);
  state.liveFrame = frame;
  if (setupSelect.value === "auto" && autoSetup.see(frame)) {
    liveSolver = new Solver(options());
  }
  // In a room, two cameras give the body its depth together, and what is drawn is one body from every camera there.
  const pinhole = projection(capture.camera(), SETUPS[setupId()]);
  const seen = room.see(frame, { pinhole, up: capture.camera().up });
  state.depth = seen === frame ? null : metShare(frame, seen);
  const camera = room.camera(capture.camera(), pinhole);
  state.liveBody = room.share(liveSolver.solve(seen, camera));
  // Everyone else, with depth from the other cameras that see them too.
  const before = crowd.size;
  crowd.solve(peopleIn(seen), camera, options);
  // Someone came or went: the view moves to show everyone.
  if (crowd.size !== before) {
    frameEveryone();
  }
  if (state.recording) {
    state.recording.push(frame);
    timeline.setRecording(state.recording.length, frame.t);
  }
});

const stopLive = (): void => {
  if (!state.live) {
    return;
  }
  state.live = false;
  capture.close();
  people.reset();
  crowd.clear();
  recordButton.disabled = true;
};

const startLive = async (facing: "user" | "environment"): Promise<void> => {
  state.live = true;
  state.take = null;
  crowd.clear();
  clock.pause();
  clock.load(0);
  if (state.videoUrl) {
    URL.revokeObjectURL(state.videoUrl);
  }
  state.videoUrl = null;
  video.removeAttribute("src");
  autoSetup = new AutoSetup(facing);
  resolve();
  timeline.setTake([], 0);
  liveChart.show(undefined, 0);
  try {
    await capture.open(facing);
  } catch (e) {
    state.live = false;
    info.innerHTML = `<h2>The camera didn't open</h2><p>${String((e as Error).message ?? e)}</p><p>Scripted takes and saved takes still work.</p>`;
    return;
  }
  liveSolver = new Solver(options());
  const cam = capture.camera();
  cameraBox.classList.toggle("mirrored", !!cam.mirrored);
  still.hidden = true;
  overlay.show({
    image: { width: cam.width, height: cam.height },
    video: true,
    still: false,
    labels: [],
    marks: [],
    mirrored: !!cam.mirrored,
  });
  recordButton.disabled = false;
  aimViews();
};

const startRecording = (): void => {
  if (!state.live || state.recording) {
    return;
  }
  state.recording = [];
  state.recLabels = [];
  timeline.setLabels([]);
  capture.record();
  state.recSync = room.syncNow();
  liveSolver = new Solver(options());
  recordButton.textContent = "Stop";
  recordButton.classList.add("on");
};

/** What the other cameras in the room saw meanwhile, when there were any: replayed, the take is solved from them all. */
const withOthers = (seen: readonly TakeOther[]): { other?: TakeOther; others?: TakeOther[] } => {
  const [other, ...others] = seen;
  return other ? { other, ...(others.length ? { others } : {}) } : {};
};

const stopRecording = async (): Promise<void> => {
  if (!state.recording) {
    return;
  }
  const frames = state.recording;
  state.recording = null;
  recordButton.textContent = "Record";
  recordButton.classList.remove("on");
  timeline.setRecording(null);
  const blob = await capture.stopRecording();
  const images = capture.takeImages();
  const labels = state.recLabels;
  state.recLabels = [];
  const created = new Date().toISOString();
  const name = `take-${created.slice(0, 19).replace(/[:T]/g, "-")}`;
  const take: Take = {
    version: 1,
    name,
    setup: setupId(),
    camera: { ...capture.camera(), fov: SETUPS[setupId()].fov },
    created,
    ...(blob ? { video: `${name}.webm` } : {}),
    frames,
    images,
    labels,
    ...(state.recSync ? { sync: state.recSync } : {}),
    ...withOthers(room.recorded()),
  };
  state.recSync = undefined;
  sourceSelect.value = "replay";
  openTake(take, blob);
};

// With other cameras in a room, Record and Stop reach all of them, due at one moment on the room's clock.
const room = new RoomSync(
  {
    input: $<HTMLInputElement>("room"),
    button: $<HTMLButtonElement>("join"),
    status: $<HTMLElement>("room-status"),
  },
  { record: startRecording, stop: () => void stopRecording() },
);

const objectPanel = new ObjectPanel(capture);

const faceToggle = $<HTMLInputElement>("face");

const faceLoadStatus = $<HTMLOutputElement>("face-load-status");

const showFaceLoad = (): void => {
  const { error, loading } = capture.faceLoad;
  if (!faceToggle.checked) {
    faceLoadStatus.textContent = "";
    return;
  }
  if (loading) {
    faceLoadStatus.textContent = "Loading face tracker…";
    return;
  }
  faceLoadStatus.textContent = error
    ? `Face tracker unavailable. Turn Face off and on to retry. ${error}`
    : "";
};

faceToggle.addEventListener("change", () => {
  const ready = capture.lookAtFaces(faceToggle.checked);
  showFaceLoad();
  void ready.then(showFaceLoad);
});

$<HTMLSelectElement>("people").addEventListener("change", (event) => {
  capture.lookFor(Number((event.target as HTMLSelectElement).value));
  people.reset();
  crowd.clear();
});

const heightInput = $<HTMLInputElement>("height");
heightInput.addEventListener("input", () => {
  room.height = Number(heightInput.value) > 0 ? Number(heightInput.value) : undefined;
});

recordButton.addEventListener("click", () => {
  if (state.live) {
    room.order(state.recording ? "stop" : "record");
  }
});

const download = (blob: Blob, name: string): void => {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

$<HTMLButtonElement>("save").addEventListener("click", () => {
  if (!state.take) {
    return;
  }
  download(
    new Blob([saveTake(state.take)], { type: "application/json" }),
    `${state.take.name.replace(/[^\w.-]+/g, "-")}.json`,
  );
  if (state.videoBlob && state.take.video) {
    download(state.videoBlob, state.take.video);
  }
});

// The solved take as an animation, for Blender, Maya, Unity, Unreal and the like: BVH, or glTF with a skeleton.
const exportAs = (format: "bvh" | "gltf"): void => {
  if (!state.take || !state.bodies.length) {
    return;
  }
  const name = state.take.name.replace(/[^\w.-]+/g, "-");
  // Everyone in the take, from the same origin: the take's own person, then each other person seen.
  const people = [state.bodies, ...crowd.takeBodies()];
  const from = state.bodies.find((body) => body.root)?.root ?? undefined;
  const clips = people.map((bodies, i) => ({
    clip: clipOf(bodies, 30, from),
    name: i === 0 ? name : `${name}-person-${String(i + 1)}`,
  }));
  if (format === "gltf") {
    download(new Blob([toGltfCast(clips, name)], { type: "model/gltf+json" }), `${name}.gltf`);
    return;
  }
  for (const { clip, name: each } of clips) {
    download(new Blob([toBvh(clip)], { type: "text/plain" }), `${each}.bvh`);
  }
};

$<HTMLButtonElement>("export-bvh").addEventListener("click", () => {
  exportAs("bvh");
});

$<HTMLButtonElement>("export-gltf").addEventListener("click", () => {
  exportAs("gltf");
});

const files = $<HTMLInputElement>("files");

$<HTMLButtonElement>("open").addEventListener("click", () => files.click());

files.addEventListener("change", async () => {
  const list = Array.from(files.files ?? []);
  const json = list.find((f) => f.name.endsWith(".json"));
  const vid = list.find((f) => f.type.startsWith("video/"));
  if (!json) {
    return;
  }
  try {
    const take = loadTake(await json.text());
    sourceSelect.value = "replay";
    openTake(take, vid ?? null);
  } catch (e) {
    info.innerHTML = `<h2>That isn't a take</h2><p>${String((e as Error).message ?? e)}</p>`;
  }
  files.value = "";
});

const filesB = $<HTMLInputElement>("filesB");

compareSelect.addEventListener("change", () => {
  if (compareSelect.value === "file") {
    filesB.click();
  } else {
    resolve();
  }
});

filesB.addEventListener("change", async () => {
  const f = filesB.files?.[0];
  if (f) {
    try {
      state.takeB = loadTake(await f.text());
    } catch {
      compareSelect.value = "";
    }
  } else {
    compareSelect.value = "";
  }
  filesB.value = "";
  resolve();
});

// The sources: the scripted takes, the cameras, and the take being replayed.
sourceSelect.add(new Option("Start a camera…", ""));

if (navigator.mediaDevices && "getUserMedia" in navigator.mediaDevices) {
  sourceSelect.add(new Option("Camera, front", "camera:user"));
  sourceSelect.add(new Option("Camera, rear", "camera:environment"));
}

sourceSelect.add(new Option("The take being replayed", "replay"));

sourceSelect.addEventListener("change", () => {
  const value = sourceSelect.value;
  if (value.startsWith("camera:")) {
    void startLive(value.slice(7) as "user" | "environment");
  }
});

for (const id of ["setup", "smooth", "minCutoff", "beta", "hold", "height", "limits", "balance"]) {
  $(id).addEventListener("input", () => resolve());
}

// The views of the 3D scene.
const viewButtons = Array.from(
  document.querySelectorAll<HTMLButtonElement>(".views button[data-view]"),
);

/** Where everyone is: the take's own person and everyone else, now when live, else on average over the take. */
const everyoneWhere = (): Vec3[] => {
  const own = state.live ? (currentBody()?.root ?? null) : meanRoot(state.bodies);
  return [...(own ? [own] : []), ...crowd.where()];
};

/** Aims the view turned around the body at the middle of everyone, far enough back to show them all. */
const frameEveryone = (): void => {
  const { target, radius } = framing(everyoneWhere(), currentRoot());
  orbit.target = new Vector3(target.x, target.y + 0.2, target.z);
  orbit.radius = radius;
};

const aimViews = (): void => {
  const view = state.view;
  if (view === "camera") {
    const take = state.take;
    seeing.fov = ((take?.camera.fov ?? SETUPS[setupId()].fov) * Math.PI) / 180;
    // Tilted as the camera is, so the level body lies over the image.
    const turn = turnNow();
    const [ahead, upward] = [rotate(turn, v(0, 0, -1)), rotate(turn, v(0, 1, 0))];
    seeing.upVector = new Vector3(upward.x, upward.y, upward.z);
    seeing.setTarget(new Vector3(ahead.x, ahead.y, ahead.z));
    scene.activeCamera = seeing;
  } else {
    scene.activeCamera = orbit;
    if (view === "behind") {
      orbit.alpha = -Math.PI / 2;
    }
    if (view === "side") {
      orbit.alpha = 0;
    }
    if (view === "orbit") {
      orbit.alpha = Math.PI / 2 + 0.6;
    }
    orbit.beta = view === "orbit" ? 1.15 : 1.35;
  }
  frameEveryone();
  // As the camera sees it, mirrored the same way the image is shown.
  canvas.style.transform =
    view === "camera" && cameraBox.classList.contains("mirrored") ? "scaleX(-1)" : "";
  for (const b of viewButtons) {
    b.setAttribute("aria-pressed", String(b.dataset.view === view));
  }
};

for (const b of viewButtons) {
  b.addEventListener("click", () => {
    state.view = b.dataset.view as ViewName;
    aimViews();
  });
}

scene.onPointerObservable.add((p) => {
  if (p.type !== PointerEventTypes.POINTERTAP) {
    return;
  }
  const joint = mannequin.jointOf(p.pickInfo?.pickedMesh);
  select(joint);
});

/** Where the body is shown: where the camera put it, or straight ahead at the setup's distance. */
const currentRoot = (): { x: number; y: number; z: number } => {
  const body = currentBody();
  return body?.root ?? v(0, -0.3, -SETUPS[setupId()].distance);
};

const currentBody = (): Body | null => {
  if (state.live) {
    return state.liveBody;
  }
  if (!state.take || !state.bodies.length) {
    return null;
  }
  return state.bodies[frameIndexAt(state.take, clock.t)] ?? null;
};

/** The face's line in the details, live while faces are looked for. */
const faceLines = (): string[] => {
  if (!$<HTMLInputElement>("face").checked) {
    return [];
  }
  const faces = capture.faces;
  const character = showing === "robot" ? characters.robot : characters.mannequin;
  const live =
    state.live && faces ? [faceNote(faces.status, faces.size, state.liveBody?.face)] : [];
  return [...live, characterFaceNote(character?.face ?? null)];
};

const currentFrame = (): Frame | null =>
  state.live
    ? state.liveFrame
    : state.take
      ? (state.take.frames[frameIndexAt(state.take, clock.t)] ?? null)
      : null;

/** Where the floor is under a body: under its feet when they were seen, else where its stance says. */
let floorY = -1;

const floorUnder = (body: Body, root: { y: number }): number => {
  const feet = (["leftToe", "rightToe", "leftAnkle", "rightAnkle"] as const).filter(
    (j) => body.joints[j].source === "seen",
  );
  if (feet.length) {
    return root.y + Math.min(...feet.map((j) => body.joints[j].p.y)) - 0.03;
  }
  const p = body.proportions;
  return SETUPS[setupId()].stance === "seated" ? root.y - 0.5 : root.y - p.thigh - p.shin - 0.08;
};

// Stats over the whole take, computed once per solve.
let stats: {
  coverage: ReturnType<typeof coverage>;
  jitter: ReturnType<typeof jitter>;
  diff?: ReturnType<typeof boneDifference>;
  lag?: number;
} | null = null;

const takeStats = () => {
  if (stats || !state.bodies.length) {
    return stats;
  }
  stats = { coverage: coverage(state.bodies), jitter: jitter(state.bodies) };
  if (state.bodiesB.length) {
    stats.diff = boneDifference(state.bodies, state.bodiesB);
    stats.lag = lag([state.bodiesB, state.bodies], "rightWrist");
  }
  return stats;
};

const fmt = (n: number, d = 2) => (Number.isFinite(n) ? n.toFixed(d) : "–");

let lastInfo = 0;

const showInfo = (body: Body | null): void => {
  const now = performance.now();
  if (now - lastInfo < 120) {
    return;
  }
  lastInfo = now;
  const take = state.take;
  const parts: string[] = [];
  if (state.live) {
    parts.push(
      `<h2>Live</h2><p>Trackers take ${fmt(state.inferMs, 0)} ms a frame${state.recording ? `, recording ${state.recording.length} frames` : ""}.</p>`,
    );
  } else if (take) {
    parts.push(
      `<h2>${take.name}</h2><p>${SETUPS[take.setup].label}, ${take.frames.length} frames over ${fmt(duration(take) / 1000, 1)} s${take.notes ? `. ${take.notes}` : ""}</p>`,
    );
  }
  if (body) {
    const p = body.proportions;
    const height = p.torso + p.neck + p.thigh + p.shin + 0.2;
    parts.push(
      `<h2>Body</h2><p>About ${fmt(height)} m tall from what was seen${body.root ? `, ${fmt(-body.root.z)} m from the camera` : ""}.</p>`,
    );
    const rows = (
      [
        "head",
        "chest",
        "leftElbow",
        "leftWrist",
        "rightElbow",
        "rightWrist",
        "leftKnee",
        "rightKnee",
        "leftAnkle",
        "rightAnkle",
      ] as JointName[]
    )
      .map(
        (j) =>
          `<tr><td>${j}</td><td class="${body.joints[j].source}">${body.joints[j].source}</td></tr>`,
      )
      .join("");
    parts.push(`<table>${rows}</table>`);
    for (const s of ["left", "right"] as const) {
      const h = body.hands[s];
      if (h) {
        parts.push(
          `<p>${s} hand: pinch ${fmt(h.pinch)}${h.pinch < 0.35 ? " <b>pinched</b>" : ""}, index curl ${fmt(h.curl.index)}, fist ${fmt((h.curl.middle + h.curl.ring + h.curl.pinky) / 3)}</p>`,
        );
      }
    }
    if (state.selected) {
      const j = body.joints[state.selected];
      const bone = (BONE_NAMES as BoneName[]).find((b) => BONES[b][1] === state.selected);
      const r = bone ? body.rotations[bone] : null;
      parts.push(
        `<h2>${state.selected}</h2><p>${j.source}, confidence ${fmt(j.confidence)}<br>at ${fmt(j.p.x)}, ${fmt(j.p.y)}, ${fmt(j.p.z)} m from the hips` +
          (r
            ? `<br>${bone} turned ${fmt((2 * Math.acos(Math.min(1, Math.abs(r.w))) * 180) / Math.PI, 0)}° from rest`
            : "") +
          "</p>",
      );
    }
  }
  parts.push(...faceLines());
  if (state.depth) {
    parts.push(depthNote(state.depth, state.live ? null : (state.peers[0]?.rig.stretch ?? null)));
  }
  const st = !state.live ? takeStats() : null;
  if (st) {
    const seenParts = (["head", "chest", "leftWrist", "rightWrist", "leftAnkle"] as JointName[])
      .map((j) => `${j} ${fmt(st.coverage[j] * 100, 0)}%`)
      .join(", ");
    parts.push(
      `<h2>Over the take</h2><p>Seen: ${seenParts}.<br>Shake at the wrists: ${fmt(st.jitter.leftWrist, 1)} and ${fmt(st.jitter.rightWrist, 1)} m/s².</p>`,
    );
    if (st.diff) {
      const worst = (Object.entries(st.diff) as [BoneName, { mean: number }][])
        .filter(([, d]) => Number.isFinite(d.mean))
        .sort((a, b) => b[1].mean - a[1].mean)
        .slice(0, 6);
      parts.push(
        `<h2>Against ${compareSelect.value === "raw" ? "unsmoothed" : (state.takeB?.name ?? "the other take")}</h2><p>Lags it by ${st.lag} frames at the right wrist.</p><table>${worst
          .map(([b, d]) => `<tr><td>${b}</td><td>${fmt(d.mean, 1)}°</td></tr>`)
          .join("")}</table>`,
      );
    }
  }
  const labels = takeLabels();
  if (labels?.length) {
    const m = (t: number) =>
      `${Math.floor(t / 60000)}:${String(Math.floor(t / 1000) % 60).padStart(2, "0")}`;
    parts.push(
      `<h2>Doing</h2><table>${labels.map((l, i) => `<tr><td>${m(l.t0)}</td><td style="text-align:left">${l.by === "watcher" ? "👁 " : ""}${l.text.replace(/</g, "&lt;")}</td><td><button class="light x" data-unlabel="${i}" title="Remove">×</button></td></tr>`).join("")}</table>`,
    );
  }
  if (!body && !state.live) {
    parts.push(
      "<p>Open the camera and press Record, or open a saved take. While recording, type what you are doing and press Enter: those labels go into the take, beside small pictures from the camera.</p>",
    );
  }
  info.innerHTML = parts.join("");
};

// Labels: what the person says they are doing, typed while recording or while replaying a take.
const takeLabels = (): TakeLabel[] | null =>
  state.recording
    ? state.recLabels
    : state.take && !state.live
      ? ((state.take as unknown as { labels?: TakeLabel[] }).labels ??= [])
      : null;

const labelTime = (): number => (state.recording ? (state.recording.at(-1)?.t ?? 0) : clock.t);

labelInput.addEventListener("keydown", (e) => {
  if (e.key !== "Enter") {
    return;
  }
  const text = labelInput.value.trim();
  const labels = takeLabels();
  if (!text || !labels) {
    return;
  }
  labels.push({ t0: Math.round(labelTime()), text, by: "person" });
  labels.sort((a, b) => a.t0 - b.t0);
  labelInput.value = "";
  timeline.setLabels(labels);
  lastInfo = 0;
});

info.addEventListener("click", (e) => {
  const i = (e.target as HTMLElement).closest<HTMLElement>("[data-unlabel]")?.dataset.unlabel;
  const labels = takeLabels();
  if (i === undefined || !labels) {
    return;
  }
  labels.splice(Number(i), 1);
  timeline.setLabels(labels);
  lastInfo = 0;
});

const figureButtons = Array.from(document.querySelectorAll<HTMLButtonElement>(".figures button"));

for (const b of figureButtons) {
  b.addEventListener("click", () => {
    showing = b.dataset.figure as typeof showing;
    for (const o of figureButtons) {
      o.setAttribute("aria-pressed", String(o === b));
    }
  });
}

// Save scene and Open scene: the character, its take and its face as a World file (motion/scene-file.ts).
const sceneFiles = $<HTMLInputElement>("scene-files");

$<HTMLButtonElement>("open-scene").addEventListener("click", () => {
  sceneFiles.click();
});

sceneControls(
  {
    take: () => (state.take ? { name: state.take.name, text: saveTake(state.take) } : null),
    figure: () => (showing === "robot" ? "robot" : "mannequin"),
    setFigure: (figure) => {
      figureButtons.find((button) => button.dataset.figure === figure)?.click();
    },
    height: heightInput,
    face: faceToggle,
    openTake: (text, video) => {
      sourceSelect.value = "replay";
      openTake(loadTake(text), video);
    },
    download,
    tell: (text) => {
      $<HTMLOutputElement>("scene-status").textContent = text;
    },
  },
  $<HTMLButtonElement>("save-scene"),
  sceneFiles,
);

// Each frame: the clock, the mannequins, the overlay, the timeline.
let last = performance.now();

engine.runRenderLoop(() => {
  const now = performance.now();
  const dt = now - last;
  last = now;
  // A playing video sets the time; without one, or once it has ended, the clock moves on, and loops (playing the video
  // again from the start).
  if (!state.live && state.take && clock.playing) {
    if (state.videoUrl && !video.paused) {
      clock.follow(video.currentTime * 1000);
    } else {
      clock.tick(dt);
    }
  }
  const body = currentBody();
  const root = currentRoot();
  mannequin.show(showing === "rods" || showing === "both" ? body : null, root);
  characters.mannequin?.show(showing === "mannequin" || showing === "both" ? body : null, root);
  characters.robot?.show(showing === "robot" ? body : null, root);
  if (!state.live && state.take) {
    crowd.at(frameIndexAt(state.take, clock.t));
  }
  crowd.show(state.live || !!state.take);
  if (body) {
    const target = floorUnder(body, root);
    floorY = floorY === -1 ? target : floorY + (target - floorY) * Math.min(1, dt / 300);
    floor.position.set(root.x, floorY, root.z);
  }
  if (state.takeB && state.bodiesB.length) {
    const b = state.bodiesB[frameIndexAt(state.takeB, clock.t)] ?? null;
    ghost.show(b, b?.root ?? root);
  }
  const take = state.live ? null : state.take;
  if (take && !still.hidden) {
    const img = imageAt(take, clock.t);
    if (img && still.getAttribute("src") !== img.src) {
      still.src = img.src;
    }
  }
  const marks =
    take?.marks?.filter((m) => m.t0 <= clock.t && clock.t <= (m.t1 ?? m.t0 + 1000)) ?? [];
  overlay.show({
    frame: currentFrame(),
    labels: state.recording ? state.recLabels.slice(-1) : take ? labelsAt(take, clock.t) : [],
    marks,
  });
  document.body.classList.toggle("take", !!state.recording || (!!state.take && !state.live));
  startNote.hidden = state.live || !!state.take;
  showInfo(body);
  cameraMarks.show(camerasNow());
  scene.render();
});

new ResizeObserver(() => {
  engine.resize();
}).observe(canvas);

// Settings drop over the page; Details opens the panel of what the solver knows.
const settingsPanel = $<HTMLElement>("settings");

const settingsToggle = $<HTMLButtonElement>("settings-toggle");

const detailsToggle = $<HTMLButtonElement>("details-toggle");

const showSettings = (open: boolean): void => {
  settingsPanel.hidden = !open;
  settingsToggle.setAttribute("aria-expanded", String(open));
};

settingsToggle.addEventListener("click", () => {
  showSettings(settingsPanel.hidden);
});

document.addEventListener("pointerdown", (event) => {
  const target = event.target;
  const inside =
    target instanceof Node && (settingsPanel.contains(target) || settingsToggle.contains(target));
  if (!inside) {
    showSettings(false);
  }
});

detailsToggle.addEventListener("click", () => {
  const open = document.body.classList.toggle("details");
  detailsToggle.setAttribute("aria-expanded", String(open));
});

const startNote = $<HTMLElement>("start-note");

window.addEventListener("keydown", (e) => {
  if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) {
    return;
  }
  if (e.code === "Space") {
    e.preventDefault();
    togglePlay();
  }
  if ((e.code === "ArrowLeft" || e.code === "ArrowRight") && state.take) {
    clock.step(e.code === "ArrowLeft" ? -1 : 1);
  }
});

sourceSelect.value = "";

(window as unknown as { canvasIrMotion: unknown }).canvasIrMotion = {
  state,
  clock,
  scene,
  openTake,
  resolve,
  select,
  mannequin,
  room,
  character: () => (showing === "robot" ? characters.robot : characters.mannequin),
};
