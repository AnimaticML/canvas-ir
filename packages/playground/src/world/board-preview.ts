import { Scene, replayDocument } from "canvas-ir";
import type { IRDocument, Rect } from "canvas-ir";
import type { WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";

const SIZE = { width: 640, height: 400 };

/** A placement the board knows only by its point: drawn as a labeled marker. */
const MARKER = { width: 96, height: 28 };

interface Item {
  readonly id: string;
  readonly box: Rect;
  readonly drawing?: IRDocument;
}

function drawingBox(document: IRDocument, entity: WorldEntity): Rect | undefined {
  const root = document.groups?.find(({ parent }) => parent === undefined)?.id;
  const box = root === undefined ? null : new Scene(document).bounds(root, "geometry");
  return box
    ? { ...box, x: box.x + entity.worldPosition.x, y: box.y + entity.worldPosition.y }
    : undefined;
}

function itemOf(world: WorldSnapshot, entity: WorldEntity): Item {
  const drawing =
    entity.drawingId === undefined ? undefined : world.drawings.get(entity.drawingId)?.document;
  const box = drawing && drawingBox(drawing, entity);
  const { x, y } = entity.worldPosition;
  return drawing && box
    ? { id: entity.id, box, drawing }
    : { id: entity.id, box: { x, y, ...MARKER } };
}

function union(items: readonly Item[]): Rect {
  if (items.length === 0) {
    return { x: 0, y: 0, ...SIZE };
  }
  const left = Math.min(...items.map(({ box }) => box.x));
  const top = Math.min(...items.map(({ box }) => box.y));
  const right = Math.max(...items.map(({ box }) => box.x + box.width));
  const bottom = Math.max(...items.map(({ box }) => box.y + box.height));
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/**
 * The 2D preview of a board in pixels with y down: native drawings are drawn
 * from their operations, every other entity is a marker at its position.
 */
export class BoardPreview {
  readonly element = document.createElement("canvas");

  readonly unsupported: readonly WorldEntity[] = [];

  private items: Item[] = [];

  private world: WorldSnapshot;

  private scale = 1;

  private origin = { x: 0, y: 0 };

  constructor(world: WorldSnapshot) {
    this.element.width = SIZE.width * devicePixelRatio;
    this.element.height = SIZE.height * devicePixelRatio;
    this.element.style.width = "100%";
    this.element.style.cursor = "crosshair";
    this.world = world;
    this.layout(world);
  }

  private layout(world: WorldSnapshot): void {
    this.world = world;
    this.items = [...world.entities.values()].map((entity) => itemOf(world, entity));
    const bounds = union(this.items);
    const margin = 24;
    this.scale = Math.min(
      (SIZE.width - margin * 2) / Math.max(1, bounds.width),
      (SIZE.height - margin * 2) / Math.max(1, bounds.height),
      2,
    );
    this.origin = { x: bounds.x - margin / this.scale, y: bounds.y - margin / this.scale };
  }

  show(world: WorldSnapshot, _cameraId: string | undefined, selectedId: string): void {
    this.layout(world);
    const ctx = this.element.getContext("2d");
    if (!ctx) {
      return;
    }
    const ratio = devicePixelRatio;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, this.element.width, this.element.height);
    ctx.setTransform(
      this.scale * ratio,
      0,
      0,
      this.scale * ratio,
      -this.origin.x * this.scale * ratio,
      -this.origin.y * this.scale * ratio,
    );
    for (const item of this.items) {
      this.drawItem(ctx, item, item.id === selectedId);
    }
  }

  private drawItem(ctx: CanvasRenderingContext2D, item: Item, selected: boolean): void {
    const { x, y, width, height } = item.box;
    if (item.drawing) {
      const at = this.world.entities.get(item.id)?.worldPosition ?? { x: 0, y: 0 };
      const current = ctx.getTransform();
      const view = {
        a: current.a,
        b: current.b,
        c: current.c,
        d: current.d,
        e: current.e + current.a * at.x + current.c * at.y,
        f: current.f + current.b * at.x + current.d * at.y,
      };
      ctx.save();
      replayDocument(ctx, item.drawing, { view });
      ctx.restore();
    } else {
      ctx.fillStyle = "rgba(22, 91, 219, 0.08)";
      ctx.fillRect(x, y, width, height);
      ctx.fillStyle = "#24433d";
      ctx.font = `${String(12 / this.scale)}px system-ui, sans-serif`;
      ctx.fillText(item.id, x + 4 / this.scale, y + height / 2 + 4 / this.scale, width);
    }
    ctx.lineWidth = (selected ? 2 : 1) / this.scale;
    ctx.strokeStyle = selected ? "#165bdb" : "rgba(36, 67, 61, 0.35)";
    ctx.strokeRect(x, y, width, height);
  }

  pick(event: MouseEvent): string {
    const rectangle = this.element.getBoundingClientRect();
    const x = ((event.clientX - rectangle.left) / rectangle.width) * SIZE.width;
    const y = ((event.clientY - rectangle.top) / rectangle.height) * SIZE.height;
    const point = { x: this.origin.x + x / this.scale, y: this.origin.y + y / this.scale };
    const hit = [...this.items]
      .reverse()
      .find(
        ({ box }) =>
          point.x >= box.x &&
          point.x <= box.x + box.width &&
          point.y >= box.y &&
          point.y <= box.y + box.height,
      );
    return hit?.id ?? "";
  }

  dispose(): void {
    this.items = [];
  }
}
