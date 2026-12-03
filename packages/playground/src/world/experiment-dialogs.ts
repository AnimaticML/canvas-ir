import { element } from "./controls";

function mountExperiment(name: string): void {
  const dialog = element(`${name}-dialog`, HTMLDialogElement);
  const frame = element(`${name}-embed`, HTMLIFrameElement);
  const open = (): void => {
    if (!dialog.open) {
      frame.src = `./${name}.html`;
      dialog.showModal();
    }
  };
  element(`to-${name}`, HTMLAnchorElement).addEventListener("click", (event) => {
    event.preventDefault();
    const url = new URL(location.href);
    url.searchParams.set(name, "");
    history.replaceState(null, "", url);
    open();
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
  if (new URL(location.href).searchParams.has(name)) {
    open();
  }
}

mountExperiment("lighting");
mountExperiment("breakable");
