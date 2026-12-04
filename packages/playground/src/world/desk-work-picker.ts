import type { Point } from "canvas-ir";
import { element } from "./controls";
import { fixtureWorkChoices } from "./spatial-desk";
import type { BoardWorks } from "./board-works";

export function bindWorkPicker(works: BoardWorks, fallback: () => Point): void {
  const picker = element("desk-work-picker", HTMLDialogElement);
  const target = element("desk-work-target", HTMLSelectElement);
  for (const { id, title, type } of fixtureWorkChoices()) {
    target.add(new Option(`${title} · ${type}`, id));
  }
  element("desk-add-work", HTMLButtonElement).addEventListener("click", () => {
    picker.returnValue = "";
    picker.showModal();
  });
  picker.addEventListener("close", () => {
    if (picker.returnValue === "add") {
      works.activate(works.add(target.value, works.nearbyPosition(fallback())));
    }
  });
}
