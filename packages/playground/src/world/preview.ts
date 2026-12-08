import { WorldPreview, worldViewport } from "@canvas-ir/world-example/preview";
import type { WorldEntity, WorldSnapshot } from "@canvas-ir/world-document";
import { SVGRenderer } from "three/addons/renderers/SVGRenderer.js";
import { BoardPreview } from "./board-preview";

/** What the World editor draws a document with. */
export interface Preview {
  readonly element: HTMLElement | SVGElement;
  /** Entities it does not draw. They stay in the file and can be moved by ID. */
  readonly unsupported: readonly WorldEntity[];
  show(world: WorldSnapshot, cameraId: string | undefined, selectedId: string): void;
  /** The ID of the entity under a click, or "" for none. */
  pick(event: MouseEvent): string;
  dispose(): void;
}

/** The three.js proxy preview for scenes in meters. */
class ThreePreview implements Preview {
  private readonly renderer = new SVGRenderer();

  private readonly preview: WorldPreview;

  private frame: ReturnType<WorldPreview["frame"]> | undefined;

  constructor(world: WorldSnapshot) {
    this.preview = new WorldPreview(world);
    this.renderer.setSize(worldViewport.width, worldViewport.height);
  }

  get element() {
    return this.renderer.domElement;
  }

  get unsupported() {
    return this.preview.unsupported;
  }

  show(world: WorldSnapshot, cameraId: string | undefined, selectedId: string): void {
    this.frame = this.preview.frame(world, cameraId);
    this.preview.highlight(selectedId);
    this.renderer.render(this.frame.scene, this.frame.camera);
    this.renderer.domElement.style.removeProperty("background-color");
  }

  pick(event: MouseEvent): string {
    const rectangle = this.renderer.domElement.getBoundingClientRect();
    const point = {
      x: ((event.clientX - rectangle.left) / rectangle.width) * worldViewport.width,
      y: ((event.clientY - rectangle.top) / rectangle.height) * worldViewport.height,
    };
    return this.frame?.picker.hit(point)?.named?.name ?? "";
  }

  dispose(): void {
    this.preview.dispose();
  }
}

/** A board in pixels gets the 2D drawing preview; anything else the 3D proxies. */
export function createPreview(world: WorldSnapshot): Preview {
  return world.space === "2d" && world.units === "px"
    ? new BoardPreview(world)
    : new ThreePreview(world);
}
