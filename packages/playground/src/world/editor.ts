import { moveEntity, setViewCamera, worldToSource } from "@canvas-ir/world-document";
import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import type { ChangeBuilder, Table } from "ml-collab-codec";
import { LiveShare, wireLiveControls } from "./live-share";
import { PlacementForm, element, options } from "./controls";
import { createPreview } from "./preview";
import { openWorld, previewNotice } from "./opened-world";
import type { OpenedWorld } from "./opened-world";
import { saveWorldFile } from "./files";

export class WorldEditor {
  private current: ReturnType<typeof openWorld>;

  private viewId = "";

  private selectedId = "";

  private openRequest = 0;

  private pending: OpenedWorld | undefined;

  private readonly replacement = element("replace-world", HTMLDialogElement);

  private readonly viewport = element("scene", HTMLDivElement);

  private readonly notice = element("notice", HTMLParagraphElement);

  private readonly title = element("document-label", HTMLParagraphElement);

  private readonly views = element("view", HTMLSelectElement);

  private readonly cameras = element("camera", HTMLSelectElement);

  private readonly entities = element("entity", HTMLSelectElement);

  private readonly detail = element("entity-detail", HTMLParagraphElement);

  private readonly file = element("file", HTMLInputElement);

  private readonly undo = element("undo", HTMLButtonElement);

  private readonly placement = new PlacementForm();

  private cameraId: string | undefined;

  private readonly live = new LiveShare({
    open: () => ({
      id: this.current.authoring.world.id,
      source: this.current.authoring.exportSource(),
    }),
    shared: (table) => {
      this.adopt(table);
    },
    status: (text) => {
      element("live-status", HTMLParagraphElement).textContent = text;
    },
    ended: () => {
      element("live-join", HTMLButtonElement).textContent = "Share live";
    },
  });

  constructor(private readonly template: string) {
    this.current = openWorld({
      authoring: new AuthoringDocument(template),
      name: "Interview template",
    });
    this.viewport.replaceChildren(this.current.preview.element);
    this.wireFiles();
    this.wireEditor();
    wireLiveControls(this.live, (message) => {
      this.showNotice(message);
    });
    this.showDocument();
  }

  private wireFiles(): void {
    element("open", HTMLButtonElement).addEventListener("click", () => {
      this.file.click();
    });
    this.file.addEventListener("change", () => {
      void this.readFile();
    });
    element("template", HTMLButtonElement).addEventListener("click", () => {
      this.openRequest += 1;
      this.attempt(() => {
        this.requestReplacement(this.template, "Interview template");
      });
    });
    element("save", HTMLButtonElement).addEventListener("click", () => {
      this.attempt(() => {
        this.save();
      });
    });
    this.replacement.addEventListener("cancel", () => {
      this.pending = undefined;
    });
    element("replace-world-form", HTMLFormElement).addEventListener("submit", (event) => {
      event.preventDefault();
      this.confirmReplacement(event.submitter);
    });
  }

  private wireEditor(): void {
    this.views.addEventListener("change", () => {
      this.viewId = this.views.value;
      this.showView();
    });
    this.cameras.addEventListener("change", () => {
      const cameraId = this.cameras.value || undefined;
      this.change(
        (authoring) => {
          authoring.camera(this.viewId, cameraId);
        },
        (builder) => {
          setViewCamera(builder, this.viewId, cameraId);
        },
      );
    });
    this.entities.addEventListener("change", () => {
      this.select(this.entities.value);
    });
    this.viewport.addEventListener("click", (event) => {
      this.pick(event);
    });
    this.wireEdits();
  }

  private wireEdits(): void {
    this.undo.addEventListener("click", () => {
      if (this.live.active) {
        this.attempt(() => {
          this.live.undo();
        });
        return;
      }
      this.edit((authoring) => {
        authoring.undo();
      });
    });
    this.placement.form.addEventListener("submit", (event) => {
      event.preventDefault();
      const position = this.placement.read();
      this.change(
        (authoring) => {
          authoring.move(this.selectedId, position);
        },
        (builder) => {
          moveEntity(builder, this.selectedId, position);
        },
      );
    });
  }

  /** An edit: to the room when sharing live, otherwise to the open document. */
  private change(
    local: (authoring: AuthoringDocument) => void,
    shared: (builder: ChangeBuilder) => void,
  ): void {
    if (!this.live.active) {
      this.edit(local);
      return;
    }
    this.attempt(() => {
      this.live.edit(shared);
    });
  }

  /** The shared World changed: show it, keeping the view and selection where they still exist. */
  private adopt(table: Table): void {
    const { viewId, selectedId } = this;
    const authoring = new AuthoringDocument(worldToSource(table));
    const savedSource = this.current.savedSource;
    this.current.preview.dispose();
    this.current = { ...openWorld({ authoring, name: "Shared live" }), savedSource };
    this.viewport.replaceChildren(this.current.preview.element);
    this.showDocument();
    const world = authoring.world;
    this.viewId = world.views.has(viewId) ? viewId : this.viewId;
    this.views.value = this.viewId;
    this.selectedId = world.entities.has(selectedId) ? selectedId : "";
    this.showEntity();
    this.showView();
    this.undo.disabled = false;
  }

  private async readFile(): Promise<void> {
    const file = this.file.files?.[0];
    this.file.value = "";
    if (!file) {
      return;
    }
    const request = ++this.openRequest;
    try {
      const source = await file.text();
      if (request === this.openRequest) {
        this.requestReplacement(source, file.name);
      }
    } catch (error) {
      if (request === this.openRequest) {
        this.showError(error, file.name);
      }
    }
  }

  private save(): void {
    const { authoring } = this.current;
    const source = authoring.exportSource();
    saveWorldFile(authoring.world.id, source);
    this.current.savedSource = source;
  }

  private requestReplacement(source: string, name: string): void {
    const next = { authoring: new AuthoringDocument(source), name };
    if (this.current.authoring.exportSource() === this.current.savedSource) {
      this.replaceWorld(next);
      return;
    }
    this.pending = next;
    element("replace-world-message", HTMLParagraphElement).textContent =
      `Save your current changes before opening ${name}?`;
    if (!this.replacement.open) {
      this.replacement.showModal();
    }
  }

  private confirmReplacement(submitter: HTMLElement | null): void {
    const next = this.pending;
    this.pending = undefined;
    this.replacement.close();
    const choice = submitter instanceof HTMLButtonElement ? submitter.value : "";
    if (!next || (choice !== "save" && choice !== "discard")) {
      return;
    }
    this.attempt(() => {
      if (choice === "save") {
        this.save();
      }
      this.replaceWorld(next);
    });
  }

  private replaceWorld(file: OpenedWorld): void {
    const next = openWorld(file);
    this.current.preview.dispose();
    this.current = next;
    this.viewport.replaceChildren(next.preview.element);
    this.showDocument();
  }

  private showDocument(): void {
    const { authoring, name } = this.current;
    const world = authoring.world;
    this.viewId = world.views.keys().next().value ?? "";
    this.selectedId = "";
    this.title.textContent = `${world.id} · ${world.space.toUpperCase()} · ${name}`;
    element("save", HTMLButtonElement).disabled = false;
    options(this.views, world.views.keys(), "Overview");
    this.views.value = this.viewId;
    options(this.entities, world.entities.keys(), "Choose an entity");
    this.showEntity();
    this.showView();
    this.showNotice(previewNotice(this.current));
  }

  private showView(): void {
    const { authoring } = this.current;
    const world = authoring.world;
    const view = world.views.get(this.viewId);
    this.cameras.disabled = view === undefined;
    const defaultLabel = world.defaultCameraId
      ? `World default (${world.defaultCameraId})`
      : undefined;
    options(this.cameras, view ? world.cameras.keys() : [], view ? defaultLabel : "Overview");
    this.cameras.value = view?.cameraOverrideId ?? "";
    this.cameraId = view?.cameraId;
    this.undo.disabled = !authoring.canUndo;
    this.draw();
  }

  private showEntity(): void {
    const { world } = this.current.authoring;
    const entity = world.entities.get(this.selectedId);
    this.entities.value = this.selectedId;
    this.detail.textContent = entity?.kind ?? "";
    this.placement.show(world, entity);
  }

  private select(id: string): void {
    this.selectedId = id;
    this.live.select(id);
    this.showEntity();
    this.draw();
  }

  private pick(event: MouseEvent): void {
    this.select(this.current.preview.pick(event));
  }

  private draw(): void {
    this.current.preview.show(this.current.authoring.world, this.cameraId, this.selectedId);
  }

  private edit(change: (authoring: AuthoringDocument) => void): void {
    this.attempt(() => {
      const { authoring } = this.current;
      change(authoring);
      this.current.preview.dispose();
      this.current.preview = createPreview(authoring.world);
      this.viewport.replaceChildren(this.current.preview.element);
      this.showEntity();
      this.showView();
    });
  }

  private attempt(action: () => void): void {
    try {
      action();
      this.showNotice(previewNotice(this.current));
    } catch (error) {
      this.showError(error);
    }
  }

  private showError(error: unknown, context = "World"): void {
    const message = error instanceof Error ? error.message : String(error);
    this.showNotice(`${context}: ${message}`);
  }

  private showNotice(message: string): void {
    this.notice.textContent = message;
    this.notice.hidden = !message;
  }
}
