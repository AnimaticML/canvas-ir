import { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { WorldPreview, worldViewport } from "@canvas-ir/world-example/preview";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { PlacementForm, element, options } from "./controls";
import { saveWorldFile } from "./files";

interface OpenedWorld {
  readonly authoring: AuthoringDocument;
  readonly name: string;
}

function openWorld({ authoring, name }: OpenedWorld) {
  const preview = new WorldPreview(authoring.world);
  return { authoring, preview, name, savedSource: authoring.exportSource() };
}

function previewNotice({ authoring, preview }: ReturnType<typeof openWorld>): string {
  const missing = preview.unsupported.map(({ id, kind }) => `${id} (${kind})`);
  const notes: string[] = [];
  if (missing.length) {
    notes.push(`Unsupported preview components: ${missing.join(", ")}.`);
  }
  if (authoring.world.resources.size) {
    notes.push("External resources are kept in the file. The preview uses proxies.");
  }
  if ([...authoring.world.entities.values()].some((entity) => entity.parameters !== undefined)) {
    notes.push("Component parameters are kept in the file.");
  }
  return notes.join(" ");
}

export class WorldEditor {
  private current: ReturnType<typeof openWorld>;

  private viewId = "";

  private selectedId = "";

  private openRequest = 0;

  private pending: OpenedWorld | undefined;

  private readonly replacement = element("replace-world", HTMLDialogElement);

  private readonly renderer = new SVGRenderer();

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

  private frame: ReturnType<WorldPreview["frame"]> | undefined;

  constructor(private readonly template: string) {
    this.current = openWorld({
      authoring: new AuthoringDocument(template),
      name: "Interview template",
    });
    this.renderer.setSize(worldViewport.width, worldViewport.height);
    this.viewport.append(this.renderer.domElement);
    this.wireFiles();
    this.wireEditor();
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
      this.edit((authoring) => {
        authoring.camera(this.viewId, this.cameras.value || undefined);
      });
    });
    this.entities.addEventListener("change", () => {
      this.select(this.entities.value);
    });
    this.viewport.addEventListener("click", (event) => {
      this.pick(event);
    });
    this.undo.addEventListener("click", () => {
      this.edit((authoring) => {
        authoring.undo();
      });
    });
    this.placement.form.addEventListener("submit", (event) => {
      event.preventDefault();
      this.edit((authoring) => {
        authoring.move(this.selectedId, this.placement.read());
      });
    });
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
    const { authoring, preview } = this.current;
    const world = authoring.world;
    const view = world.views.get(this.viewId);
    this.cameras.disabled = view === undefined;
    const defaultLabel = world.defaultCameraId
      ? `World default (${world.defaultCameraId})`
      : undefined;
    options(this.cameras, view ? world.cameras.keys() : [], view ? defaultLabel : "Overview");
    this.cameras.value = view?.cameraOverrideId ?? "";
    this.frame = preview.frame(world, view?.cameraId);
    this.undo.disabled = !authoring.canUndo;
    this.draw();
  }

  private showEntity(): void {
    const { world } = this.current.authoring;
    const entity = world.entities.get(this.selectedId);
    this.entities.value = this.selectedId;
    this.detail.textContent = entity?.kind ?? "";
    this.placement.show(world.space, entity);
  }

  private select(id: string): void {
    this.selectedId = id;
    this.showEntity();
    this.draw();
  }

  private pick(event: MouseEvent): void {
    const rectangle = this.renderer.domElement.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rectangle.left) / rectangle.width) * worldViewport.width,
      y: ((event.clientY - rectangle.top) / rectangle.height) * worldViewport.height,
    };
    this.select(this.frame?.picker.hit(point)?.named?.name ?? "");
  }

  private draw(): void {
    if (this.frame) {
      const { scene, camera } = this.frame;
      this.current.preview.highlight(this.selectedId);
      this.renderer.render(scene, camera);
      this.renderer.domElement.style.removeProperty("background-color");
    }
  }

  private edit(change: (authoring: AuthoringDocument) => void): void {
    this.attempt(() => {
      const { authoring } = this.current;
      change(authoring);
      this.current.preview.dispose();
      this.current.preview = new WorldPreview(authoring.world);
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
