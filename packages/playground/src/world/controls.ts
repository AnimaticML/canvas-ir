import type { WorldEntity, WorldPosition, WorldSnapshot } from "@canvas-ir/world-document";

export function element<T extends HTMLElement>(id: string, type: abstract new () => T): T {
  const node = document.getElementById(id);
  if (!(node instanceof type)) {
    throw new Error(`Missing editor control "${id}"`);
  }
  return node;
}

export function options(select: HTMLSelectElement, values: Iterable<string>, first?: string): void {
  const items = [...values].map((value) => new Option(value, value));
  if (first !== undefined) {
    items.unshift(new Option(first, ""));
  }
  select.replaceChildren(...items);
}

export class PlacementForm {
  readonly form = element("placement", HTMLFormElement);

  private readonly fields = element("coordinates", HTMLFieldSetElement);

  private readonly origin = element("origin", HTMLParagraphElement);

  private readonly x = element("position-x", HTMLInputElement);

  private readonly y = element("position-y", HTMLInputElement);

  private readonly z = element("position-z", HTMLInputElement);

  private readonly zLabel = element("position-z-label", HTMLLabelElement);

  private readonly units = element("position-units", HTMLSpanElement);

  show(world: Pick<WorldSnapshot, "space" | "units">, entity?: WorldEntity): void {
    const { space } = world;
    this.units.textContent = world.units ?? "m";
    this.zLabel.hidden = space === "2d";
    this.z.disabled = this.zLabel.hidden;
    this.fields.disabled = entity === undefined;
    const origin = entity?.relativeTo ?? entity?.parentId;
    this.origin.textContent = origin ? `Relative to ${origin}` : "World origin";
    this.showPosition(entity?.position);
  }

  private showPosition(position?: WorldPosition): void {
    this.x.value = position ? String(position.x) : "";
    this.y.value = position ? String(position.y) : "";
    this.z.value = position?.z === undefined ? "" : String(position.z);
  }

  read(): WorldPosition {
    const x = this.x.valueAsNumber;
    const y = this.y.valueAsNumber;
    const z = this.z.disabled || this.z.value === "" ? undefined : this.z.valueAsNumber;
    return { x, y, ...(z === undefined ? {} : { z }) };
  }
}
