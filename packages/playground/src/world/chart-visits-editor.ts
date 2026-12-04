import { CHART_MONTHS, DEFAULT_VISITS, MAX_VISITS } from "../chart-data";
import type { ChartVisitEdit } from "../chart-data";
import { element } from "./controls";
import type { SampleInstance } from "./sample-instance";

type EditableChart = Pick<SampleInstance, "id" | "visits"> & { readonly mountToken: symbol };

type ListCharts = () => readonly EditableChart[];

type SaveVisits = (
  id: string,
  mountToken: symbol,
  edits: readonly ChartVisitEdit[],
) => Promise<void>;

class ChartVisitsEditor {
  private readonly dialog = element("chart-visits-editor", HTMLDialogElement);

  private readonly chart = element("edit-chart-id", HTMLSelectElement);

  private readonly month = element("edit-chart-month", HTMLSelectElement);

  private readonly count = element("edit-chart-visits", HTMLInputElement);

  private readonly status = element("chart-visit-status", HTMLParagraphElement);

  private readonly summary = element("chart-visit-draft", HTMLParagraphElement);

  private readonly edits = new Map<number, ChartVisitEdit>();

  private charts: readonly EditableChart[] = [];

  constructor(
    private readonly list: ListCharts,
    private readonly save: SaveVisits,
  ) {
    this.count.max = String(MAX_VISITS);
    this.month.replaceChildren(...CHART_MONTHS.map((name) => new Option(name, name)));
    this.chart.addEventListener("change", () => {
      this.showCount();
    });
    this.month.addEventListener("change", () => {
      this.showCount();
    });
    this.count.addEventListener("input", () => {
      this.recordEdit();
    });
    this.dialog.addEventListener("submit", (event) => {
      if (event.submitter?.getAttribute("value") === "save") {
        event.preventDefault();
        void this.submit();
      }
    });
  }

  open(): void {
    this.charts = this.list();
    if (this.charts.length === 0) {
      return;
    }
    this.edits.clear();
    this.showDraft();
    this.chart.replaceChildren(...this.charts.map(({ id }) => new Option(id, id)));
    this.month.selectedIndex = 0;
    this.showCount();
    this.dialog.showModal();
  }

  private selectedChart(): EditableChart | undefined {
    return this.charts.find(({ id }) => id === this.chart.value);
  }

  private originalCount(month: number): number | undefined {
    return (this.selectedChart()?.visits ?? DEFAULT_VISITS)[month];
  }

  private showCount(): void {
    const month = this.month.selectedIndex;
    const visits = this.edits.get(month)?.visits ?? this.originalCount(month);
    this.count.value = visits === undefined ? "" : String(visits);
    this.status.textContent = "";
  }

  private recordEdit(): void {
    const month = this.month.selectedIndex;
    const expected = this.originalCount(month);
    const visits = this.count.valueAsNumber;
    if (expected === undefined) {
      return;
    }
    if (visits === expected) {
      this.edits.delete(month);
    } else {
      this.edits.set(month, { month, expected, visits });
    }
    this.showDraft();
    this.status.textContent = "";
  }

  private showDraft(): void {
    const changed = CHART_MONTHS.filter((_month, index) => this.edits.has(index));
    this.chart.disabled = changed.length > 0;
    this.summary.textContent = changed.length > 0 ? `Unsaved months: ${changed.join(", ")}` : "";
  }

  private async submit(): Promise<void> {
    const chart = this.selectedChart();
    if (!chart) {
      return;
    }
    try {
      await this.save(chart.id, chart.mountToken, [...this.edits.values()]);
      this.dialog.close("save");
    } catch (error) {
      this.status.textContent = error instanceof Error ? error.message : String(error);
    }
  }
}

export function bindChartVisitsEditor(list: ListCharts, save: SaveVisits): () => void {
  const editor = new ChartVisitsEditor(list, save);
  return () => {
    editor.open();
  };
}
