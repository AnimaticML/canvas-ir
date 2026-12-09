import type { ServerEvent } from "ml-collab-codec";
import { options } from "./controls";
import { createPreview } from "./preview";
import { ShellWorldAuthoring } from "./shell-authoring";
import type { WorldConnection } from "./shell-authoring";

type ConnectWorld = (options: {
  parentOrigin: string;
  onEvents: (events: unknown) => void;
}) => Promise<WorldConnection>;

function labeled(label: string, control: HTMLElement) {
  const wrapper = document.createElement("label");
  wrapper.append(label, " ", control);
  return wrapper;
}

class ShellWorldEditor {
  private readonly title = document.createElement("h1");

  private readonly viewport = document.createElement("div");

  private readonly status = document.createElement("p");

  private readonly views = document.createElement("select");

  private readonly targets = document.createElement("select");

  private readonly xCoordinate = this.coordinate();

  private readonly yCoordinate = this.coordinate();

  private readonly zCoordinate = this.coordinate();

  private readonly save = document.createElement("button");

  private preview?: ReturnType<typeof createPreview>;

  constructor(private readonly authoring: ShellWorldAuthoring) {
    this.status.setAttribute("role", "status");
    this.save.type = "button";
    this.save.textContent = "Save position";
    this.save.addEventListener("click", () => {
      void this.persistPosition();
    });
    this.views.addEventListener("change", () => {
      this.draw();
    });
    this.targets.addEventListener("change", () => {
      this.showPosition();
    });
    document.body.append(this.title, labeled("View", this.views), this.viewport, this.status);
    if (authoring.writable) {
      document.body.append(
        labeled("Entity or camera", this.targets),
        labeled("X", this.xCoordinate),
        labeled("Y", this.yCoordinate),
        labeled("Z", this.zCoordinate),
        this.save,
      );
    }
    this.render();
  }

  private coordinate() {
    const input = document.createElement("input");
    input.type = "number";
    input.step = "any";
    return input;
  }

  receive(events: ServerEvent[]): void {
    this.authoring.receive(events);
    this.render();
  }

  private render(): void {
    const world = this.authoring.world;
    this.title.textContent = `World: ${world.id}`;
    const view = this.views.value;
    const target = this.targets.value;
    options(this.views, world.views.keys(), "Overview");
    options(this.targets, [...world.entities.keys(), ...world.cameras.keys()], "Choose a target");
    this.views.value = world.views.has(view) ? view : "";
    this.targets.value = target;
    this.showPosition();
  }

  private showPosition(): void {
    const position = this.target()?.position;
    this.xCoordinate.value = position ? String(position.x) : "";
    this.yCoordinate.value = position ? String(position.y) : "";
    this.zCoordinate.value = position?.z === undefined ? "" : String(position.z);
    this.zCoordinate.disabled = this.authoring.world.space === "2d";
    this.save.disabled = !position;
    this.draw();
  }

  private target() {
    const { entities, cameras } = this.authoring.world;
    const id = this.targets.value;
    return entities.get(id) ?? cameras.get(id);
  }

  private draw(): void {
    const world = this.authoring.world;
    this.preview?.dispose();
    this.preview = createPreview(world);
    this.preview.show(world, world.views.get(this.views.value)?.cameraId, this.targets.value);
    this.viewport.replaceChildren(this.preview.element);
  }

  private async persistPosition(): Promise<void> {
    const id = this.targets.value;
    const x = this.xCoordinate.valueAsNumber;
    const y = this.yCoordinate.valueAsNumber;
    const z = this.zCoordinate.valueAsNumber;
    if (!this.target() || !Number.isFinite(x) || !Number.isFinite(y)) {
      this.status.textContent = "Enter a valid position.";
      return;
    }
    this.save.disabled = true;
    try {
      const kind = this.authoring.world.cameras.has(id) ? "camera" : "entity";
      await this.authoring.save({
        kind,
        id,
        position: { x, y, ...(Number.isFinite(z) ? { z } : {}) },
      });
      this.render();
      this.status.textContent = "World saved.";
    } catch {
      this.status.textContent = "The position could not be saved.";
    } finally {
      this.save.disabled = false;
    }
  }
}

export async function openShellWorld(connect: ConnectWorld): Promise<void> {
  const parentOrigin = document.querySelector<HTMLMetaElement>(
    'meta[name="shell-origin"]',
  )?.content;
  if (!parentOrigin) {
    throw new Error("Missing Shell origin");
  }
  const pending: ServerEvent[][] = [];
  let deliver = (events: ServerEvent[]) => {
    pending.push(events);
  };
  const connection = await connect({
    parentOrigin,
    onEvents: (events) => {
      if (Array.isArray(events)) {
        deliver(events as ServerEvent[]);
      }
    },
  });
  const editor = new ShellWorldEditor(new ShellWorldAuthoring(connection));
  for (const events of pending) {
    editor.receive(events);
  }
  deliver = (events) => {
    editor.receive(events);
  };
}
