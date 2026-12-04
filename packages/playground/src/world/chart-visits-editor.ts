import { CHART_MONTHS, DEFAULT_VISITS, MAX_VISITS } from "../chart-data";
import type { ChartVisitEdit } from "../chart-data";
import { element } from "./controls";
import type { SampleInstance } from "./sample-instance";

type EditableChart = Pick<SampleInstance, "id" | "visits">;

type ListCharts = () => readonly EditableChart[];

type SaveVisit = (id: string, edit: ChartVisitEdit) => Promise<void>;

async function saveAndClose(
  dialog: HTMLDialogElement,
  status: HTMLParagraphElement,
  pending: Promise<void>,
): Promise<void> {
  try {
    await pending;
    dialog.close("save");
  } catch (error) {
    status.textContent = error instanceof Error ? error.message : String(error);
  }
}

export function bindChartVisitsEditor(list: ListCharts, save: SaveVisit): () => void {
  const dialog = element("chart-visits-editor", HTMLDialogElement);
  const chart = element("edit-chart-id", HTMLSelectElement);
  const month = element("edit-chart-month", HTMLSelectElement);
  const count = element("edit-chart-visits", HTMLInputElement);
  const status = element("chart-visit-status", HTMLParagraphElement);
  count.max = String(MAX_VISITS);
  month.replaceChildren(...CHART_MONTHS.map((name) => new Option(name, name)));
  let samples: ReturnType<typeof list> = [];
  const visits = () => samples.find(({ id }) => id === chart.value)?.visits ?? DEFAULT_VISITS;
  const showCount = (): void => {
    count.value = String(visits()[month.selectedIndex]);
    status.textContent = "";
  };
  chart.addEventListener("change", showCount);
  month.addEventListener("change", showCount);
  dialog.addEventListener("submit", (event) => {
    if (event.submitter?.getAttribute("value") !== "save") {
      return;
    }
    event.preventDefault();
    const expected = visits()[month.selectedIndex];
    if (chart.value && expected !== undefined) {
      const edit = { month: month.selectedIndex, expected, visits: count.valueAsNumber };
      void saveAndClose(dialog, status, save(chart.value, edit));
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
