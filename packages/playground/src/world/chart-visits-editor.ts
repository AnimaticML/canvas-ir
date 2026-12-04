import { CHART_MONTHS, DEFAULT_VISITS, MAX_VISITS } from "../chart-data";
import { element } from "./controls";
import type { SampleInstance } from "./sample-instance";

type EditableChart = Pick<SampleInstance, "id" | "visits">;

export function bindChartVisitsEditor(
  list: () => readonly EditableChart[],
  save: (id: string, visits: readonly number[]) => void,
): () => void {
  const dialog = element("chart-visits-editor", HTMLDialogElement);
  const chart = element("edit-chart-id", HTMLSelectElement);
  const month = element("edit-chart-month", HTMLSelectElement);
  const count = element("edit-chart-visits", HTMLInputElement);
  count.max = String(MAX_VISITS);
  month.replaceChildren(...CHART_MONTHS.map((name) => new Option(name, name)));
  let samples: ReturnType<typeof list> = [];
  const visits = () => samples.find(({ id }) => id === chart.value)?.visits ?? DEFAULT_VISITS;
  const showCount = (): void => {
    count.value = String(visits()[month.selectedIndex]);
  };
  chart.addEventListener("change", showCount);
  month.addEventListener("change", showCount);
  dialog.addEventListener("submit", (event) => {
    if (chart.value && event.submitter?.getAttribute("value") === "save") {
      const changed = [...visits()];
      changed[month.selectedIndex] = count.valueAsNumber;
      save(chart.value, changed);
    }
  });
  return () => {
    samples = list();
    if (samples.length === 0) {
      return;
    }
    chart.replaceChildren(...samples.map(({ id }) => new Option(id, id)));
    month.selectedIndex = 0;
    showCount();
    dialog.showModal();
  };
}
