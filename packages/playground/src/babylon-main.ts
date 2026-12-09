// The Babylon page's entry: the playground's board as the floor of a room, a switch between 2D and 3D, and the HUD line that shows each event's path.
import { startBabylon } from "./babylon";
import type { BabylonRuntime } from "./babylon";
import { saveWorldFile } from "./world/files";

const event = document.getElementById("event")!;

if (matchMedia("(pointer: coarse)").matches) {
  document.getElementById("hint")!.textContent =
    "Tap what is drawn on the table to use it · drag to orbit the pin · two fingers slide, pinch and turn · tap the table to move the pin, double-tap to look down · double-tap a window's title bar to lift it as a tablet · two fingers on its title bar carry and turn it, on its face pinch to zoom in";
}

const hud = document.querySelector(".hud") as HTMLElement;

const fly = document.getElementById("fly") as HTMLButtonElement;

const head = document.getElementById("head") as HTMLButtonElement;

const saveRoom = document.getElementById("save-room") as HTMLButtonElement;

const openRoom = document.getElementById("open-room") as HTMLLabelElement;

const roomFile = document.getElementById("room-file") as HTMLInputElement;

const running = startBabylon({
  canvas: document.getElementById("scene") as HTMLCanvasElement,
  frame: document.getElementById("page") as HTMLIFrameElement,
  toggle: document.getElementById("toggle") as HTMLButtonElement,
  fly: fly,
  head,
  start: location.hash === "#3d" ? "3d" : "2d",
  tilt: location.hash === "#tilt",
  onEvent: (text) => (event.textContent = text),
  onMode: (mode) => {
    hud.style.display = mode === "3d" ? "" : "none";
    fly.hidden = mode !== "3d";
    head.hidden = mode !== "3d" || !navigator.mediaDevices?.getUserMedia;
    saveRoom.hidden = openRoom.hidden = mode !== "3d";
    history.replaceState(null, "", mode === "3d" ? "#3d" : location.pathname + location.search);
  },
});

// The room saves as a World file, and opens one: its tablets stand where the file says.
const openRoomFile = async (runtime: BabylonRuntime, file: File): Promise<void> => {
  try {
    const missing = await runtime.openRoom(await file.text());
    event.textContent = missing.length
      ? `Opened the room; not open on the board: ${missing.join(", ")}`
      : "Opened the room";
  } catch (error) {
    event.textContent = error instanceof Error ? error.message : String(error);
  }
};

void running.then((runtime) => {
  saveRoom.addEventListener("click", () => {
    saveWorldFile("playground-room", runtime.saveRoom());
  });
  roomFile.addEventListener("change", () => {
    const file = roomFile.files?.[0];
    roomFile.value = "";
    if (file) {
      void openRoomFile(runtime, file);
    }
  });
});
