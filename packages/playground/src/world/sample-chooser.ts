import { element } from "./controls";
import { listSampleComponents } from "./sample-instance";

export function bindSampleChooser(add: (component: string) => void): () => void {
  const dialog = element("sample-chooser", HTMLDialogElement);
  const choices = element("sample-component", HTMLSelectElement);
  choices.replaceChildren(
    ...listSampleComponents().map(({ component, label }) => new Option(label, component)),
  );
  dialog.addEventListener("submit", (event) => {
    if (event.submitter?.getAttribute("value") === "add") {
      add(choices.value);
    }
  });
  return () => {
    choices.selectedIndex = 0;
    dialog.showModal();
  };
}
