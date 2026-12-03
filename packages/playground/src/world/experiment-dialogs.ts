import { element } from "./controls";

function mountExperiment(name: string, source: (mode: string) => string): void {
  const dialog = element(`${name}-dialog`, HTMLDialogElement);
  const frame = element(`${name}-embed`, HTMLIFrameElement);
  const open = (mode: string): void => {
    if (!dialog.open) {
      frame.src = source(mode);
      dialog.showModal();
    }
  };
  const link = element(`to-${name}`, HTMLAnchorElement);
  link.addEventListener("click", (event) => {
    event.preventDefault();
    const url = new URL(location.href);
    const mode = new URL(link.href).searchParams.get(name) ?? "";
    url.searchParams.set(name, mode);
    history.replaceState(null, "", url);
    open(mode);
  });
  element(`close-${name}`, HTMLButtonElement).addEventListener("click", () => {
    dialog.close();
  });
  dialog.addEventListener("close", () => {
    frame.removeAttribute("src");
    const url = new URL(location.href);
    url.searchParams.delete(name);
    history.replaceState(null, "", url);
  });
  const mode = new URL(location.href).searchParams.get(name);
  if (mode !== null) {
    open(mode);
  }
}

mountExperiment("lighting", () => "./lighting.html");
mountExperiment("breakable", () => "./breakable.html");
mountExperiment(
  "rules",
  (mode) => `./rules.html?mode=${mode === "arcade" ? "arcade" : "tabletop"}`,
);
