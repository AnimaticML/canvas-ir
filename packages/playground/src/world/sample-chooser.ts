import { element } from "./controls";
import { listSampleComponents, SAMPLE_TEXT_LIMIT, supportsSampleText } from "./sample-instance";
import type { SampleInstance } from "./sample-instance";

export type SampleChoice = Pick<SampleInstance, "component" | "text">;

export function bindSampleChooser(add: (choice: SampleChoice) => void): () => void {
  const dialog = element("sample-chooser", HTMLDialogElement);
  const choices = element("sample-component", HTMLSelectElement);
  const textField = element("sample-text-field", HTMLLabelElement);
  const textInput = element("sample-text", HTMLTextAreaElement);
  textInput.maxLength = SAMPLE_TEXT_LIMIT;
  const updateTextField = (): void => {
    textField.hidden = !supportsSampleText(choices.value);
  };
  choices.addEventListener("change", updateTextField);
  choices.replaceChildren(
    ...listSampleComponents().map(({ component, label }) => new Option(label, component)),
  );
  dialog.addEventListener("submit", (event) => {
    if (event.submitter?.getAttribute("value") === "add") {
      const text = textInput.value;
      add({
        component: choices.value,
        ...(!textField.hidden && text.trim() ? { text } : {}),
      });
    }
  });
  return () => {
    choices.selectedIndex = 0;
    textInput.value = "";
    updateTextField();
    dialog.showModal();
  };
}
