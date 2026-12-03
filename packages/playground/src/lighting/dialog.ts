import { element } from "../world/controls";

const dialog = element("lighting-dialog", HTMLDialogElement);

const frame = element("lighting-embed", HTMLIFrameElement);

function open(): void {
  if (!dialog.open) {
    frame.src = "./lighting.html";
    dialog.showModal();
  }
}

element("to-lighting", HTMLAnchorElement).addEventListener("click", (event) => {
  event.preventDefault();
  const url = new URL(location.href);
  url.searchParams.set("lighting", "");
  history.replaceState(null, "", url);
  open();
});

element("close-lighting", HTMLButtonElement).addEventListener("click", () => {
  dialog.close();
});

dialog.addEventListener("close", () => {
  frame.removeAttribute("src");
  const url = new URL(location.href);
  url.searchParams.delete("lighting");
  history.replaceState(null, "", url);
});

if (new URL(location.href).searchParams.has("lighting")) {
  open();
}
