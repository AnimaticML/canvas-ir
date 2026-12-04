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

export function bindSampleTextEditor(
  list: () => readonly Pick<SampleInstance, "id" | "text">[],
  save: (id: string, text?: string) => void,
): () => void {
  const dialog = element("sample-text-editor", HTMLDialogElement);
  const choices = element("edit-sample-id", HTMLSelectElement);
  const input = element("edit-sample-text", HTMLTextAreaElement);
  input.maxLength = SAMPLE_TEXT_LIMIT;
  let samples: ReturnType<typeof list> = [];
  const showSampleText = (): void => {
    input.value = samples.find(({ id }) => id === choices.value)?.text ?? "";
  };
  choices.addEventListener("change", showSampleText);
  dialog.addEventListener("submit", (event) => {
    if (choices.value && event.submitter?.getAttribute("value") === "save") {
      save(choices.value, input.value.trim() ? input.value : undefined);
    }
  });
  return () => {
    samples = list();
    if (samples.length === 0) {
      return;
    }
    choices.replaceChildren(...samples.map(({ id }) => new Option(id, id)));
    showSampleText();
    dialog.showModal();
  };
}
