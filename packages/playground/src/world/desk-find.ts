import type { BoardWorks } from "./board-works";
import { element } from "./controls";

export function bindDeskFind(works: BoardWorks): void {
  const dialog = element("desk-find", HTMLDialogElement);
  const query = element("desk-find-query", HTMLInputElement);
  const results = element("desk-find-results", HTMLUListElement);
  const empty = element("desk-find-empty", HTMLParagraphElement);

  const refresh = (): void => {
    const matches = works.find(query.value);
    results.replaceChildren(...matches.map(makeResult));
    empty.hidden = matches.length > 0;
  };
  query.addEventListener("input", refresh);
  results.addEventListener("click", (event) => {
    const button = event.target;
    if (button instanceof HTMLButtonElement && button.dataset.placementId) {
      if (works.locate(button.dataset.placementId)) {
        dialog.close();
      } else {
        refresh();
        query.focus();
      }
    }
  });
  element("desk-find-work", HTMLButtonElement).addEventListener("click", () => {
    query.value = "";
    refresh();
    dialog.showModal();
  });
}

function makeResult({
  id,
  title,
  position,
}: ReturnType<BoardWorks["find"]>[number]): HTMLLIElement {
  const item = document.createElement("li");
  const button = document.createElement("button");
  button.type = "button";
  button.dataset.placementId = id;
  button.textContent = `${title} · x ${position.x.toFixed(1)}, y ${position.y.toFixed(1)}`;
  item.append(button);
  return item;
}
