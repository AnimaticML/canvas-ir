// Each camera in the 3D view, where the calibration thinks it stands, as a frustum of its field of view: this one at
// the origin, the others where they were calibrated to stand. Tapping one picks it: handles then move and turn it (the
// others), and a knob on its frustum's edge widens or narrows its field of view. What it was dragged to is handed on,
// so depth is met again with it.
import { PointerDragBehavior } from "@babylonjs/core/Behaviors/Meshes/pointerDragBehavior";
import { PointerEventTypes } from "@babylonjs/core/Events/pointerEvents";
import { PositionGizmo } from "@babylonjs/core/Gizmos/positionGizmo";
import { RotationGizmo } from "@babylonjs/core/Gizmos/rotationGizmo";
import { Color3 } from "@babylonjs/core/Maths/math.color";
import { Quaternion, Vector3 } from "@babylonjs/core/Maths/math.vector";
import type { AbstractMesh } from "@babylonjs/core/Meshes/abstractMesh";
import { CreateBox } from "@babylonjs/core/Meshes/Builders/boxBuilder";
import { CreateLines } from "@babylonjs/core/Meshes/Builders/linesBuilder";
import type { LinesMesh } from "@babylonjs/core/Meshes/linesMesh";
import type { Mesh } from "@babylonjs/core/Meshes/mesh";
import { TransformNode } from "@babylonjs/core/Meshes/transformNode";
import { UtilityLayerRenderer } from "@babylonjs/core/Rendering/utilityLayerRenderer";
import type { Scene } from "@babylonjs/core/scene";
import type { CameraPlace, PlacedCamera } from "@canvas-ir/motion";
import { v } from "@canvas-ir/motion";

/** How far in front of each camera its frustum ends, in meters. */
const DEPTH = 0.5;

/** The narrowest and widest field of view the knob goes to, in degrees. */
const NARROWEST = 20;

const WIDEST = 120;

const halfWidthOf = (fov: number): number => DEPTH * Math.tan((fov * Math.PI) / 360);

const fovOfHalfWidth = (half: number): number => (Math.atan(half / DEPTH) * 360) / Math.PI;

const toBabylon = (point: { x: number; y: number; z: number }): Vector3 =>
  new Vector3(point.x, point.y, point.z);

/** A box of one colour, from its faces' colours: the scene's own material shows them. */
const boxOf = (
  scene: Scene,
  name: string,
  size: { width: number; height: number; depth: number; color: Color3 },
) =>
  CreateBox(
    name,
    { ...size, faceColors: Array.from({ length: 6 }, () => size.color.toColor4()) },
    scene,
  );

/** One camera's frustum, the box at its centre that picks it, and its field of view's knob. */
class CameraMark {
  readonly node: TransformNode;

  readonly box: Mesh;

  readonly knob: Mesh;

  private lines: LinesMesh | null = null;

  private drawn = { fov: 0, aspect: 0 };

  place: CameraPlace | null = null;

  constructor(
    private readonly scene: Scene,
    readonly id: string,
  ) {
    const color = id === "" ? new Color3(0.1, 0.1, 0.2) : new Color3(0.45, 0.25, 0.85);
    this.node = new TransformNode(`camera ${id}`, scene);
    this.node.rotationQuaternion = Quaternion.Identity();
    this.box = boxOf(scene, `camera ${id} box`, { width: 0.14, height: 0.1, depth: 0.08, color });
    this.box.parent = this.node;
    const orange = new Color3(0.95, 0.55, 0.1);
    this.knob = boxOf(scene, `camera ${id} knob`, {
      width: 0.04,
      height: 0.04,
      depth: 0.04,
      color: orange,
    });
    this.knob.parent = this.node;
    this.knob.setEnabled(false);
  }

  /** Puts it where `place` says. */
  show(place: CameraPlace): void {
    this.place = place;
    this.node.position.copyFrom(toBabylon(place.position));
    const [across, upward, back] = place.axes;
    Quaternion.RotationQuaternionFromAxisToRef(
      toBabylon(across),
      toBabylon(upward),
      toBabylon(back),
      this.node.rotationQuaternion ?? Quaternion.Identity(),
    );
    this.widen(place.fov, place.aspect);
  }

  /** Draws its frustum for this field of view, and puts the knob on its edge. */
  widen(fov: number, aspect: number): void {
    const half = halfWidthOf(fov);
    this.knob.position.set(half, 0, -DEPTH);
    if (this.drawn.fov === fov && this.drawn.aspect === aspect) {
      return;
    }
    this.drawn = { fov, aspect };
    this.lines?.dispose();
    const tall = half * aspect;
    const origin = Vector3.Zero();
    const [topLeft, topRight, bottomRight, bottomLeft] = [
      new Vector3(-half, tall, -DEPTH),
      new Vector3(half, tall, -DEPTH),
      new Vector3(half, -tall, -DEPTH),
      new Vector3(-half, -tall, -DEPTH),
    ];
    const points = [
      ...[origin, topLeft, topRight, origin, bottomRight, bottomLeft],
      ...[origin, topLeft, bottomLeft, bottomRight, topRight],
    ];
    this.lines = CreateLines(`camera ${this.id} frustum`, { points }, this.scene);
    this.lines.parent = this.node;
    this.lines.color = this.id === "" ? new Color3(0.1, 0.1, 0.2) : new Color3(0.45, 0.25, 0.85);
    this.lines.isPickable = false;
  }

  /** Where it is in the view now, as dragged. */
  read(): CameraPlace | null {
    if (!this.place) {
      return null;
    }
    this.node.computeWorldMatrix(true);
    const axis = (x: number, y: number, z: number) => {
      const along = this.node.getDirection(new Vector3(x, y, z));
      return v(along.x, along.y, along.z);
    };
    const at = this.node.position;
    return {
      ...this.place,
      position: v(at.x, at.y, at.z),
      axes: [axis(1, 0, 0), axis(0, 1, 0), axis(0, 0, 1)],
      fov: fovOfHalfWidth(this.knob.position.x),
    };
  }

  dispose(): void {
    this.node.dispose(false, true);
  }
}

export class CameraMarks {
  private readonly marks = new Map<string, CameraMark>();

  private readonly layer: UtilityLayerRenderer;

  private readonly move: PositionGizmo;

  private readonly turn: RotationGizmo;

  private picked: CameraMark | null = null;

  /** Whether a handle is being dragged, so what the calibration says doesn't move the camera meanwhile. */
  private dragging = false;

  /** Whether there are cameras calibrated together, to correct. */
  private editable = false;

  constructor(
    private readonly scene: Scene,
    private readonly on: {
      /** A camera was dragged: where to. */
      readonly moved: (edit: PlacedCamera) => void;
      /** A camera was picked to correct, by its id; null when none is. */
      readonly picked: (id: string | null) => void;
    },
  ) {
    this.layer = new UtilityLayerRenderer(scene);
    this.move = new PositionGizmo(this.layer);
    this.turn = new RotationGizmo(this.layer);
    for (const gizmo of [this.move, this.turn]) {
      gizmo.scaleRatio = 0.45;
      gizmo.onDragStartObservable.add(() => {
        this.dragging = true;
      });
      gizmo.onDragEndObservable.add(() => {
        this.moved();
      });
    }
    this.pick(null);
    scene.onPointerObservable.add((pointer) => {
      if (pointer.type === PointerEventTypes.POINTERTAP) {
        this.tapped(pointer.pickInfo?.pickedMesh ?? null);
      }
    });
  }

  /** Draws these cameras, and drops the ones no longer there. */
  show(cameras: readonly PlacedCamera[]): void {
    this.editable = cameras.length > 1;
    if (!this.editable && this.picked) {
      this.pick(null);
    }
    for (const [id, mark] of this.marks) {
      if (!cameras.some((camera) => camera.id === id)) {
        this.drop(id, mark);
      }
    }
    for (const camera of cameras) {
      const mark = this.markOf(camera.id);
      if (!(this.dragging && mark === this.picked)) {
        mark.show(camera.place);
      }
    }
  }

  private drop(id: string, mark: CameraMark): void {
    if (mark === this.picked) {
      this.pick(null);
    }
    mark.dispose();
    this.marks.delete(id);
  }

  private markOf(id: string): CameraMark {
    const known = this.marks.get(id);
    if (known) {
      return known;
    }
    const mark = new CameraMark(this.scene, id);
    this.knobDrags(mark);
    this.marks.set(id, mark);
    return mark;
  }

  /** The knob slides along the frustum's edge, and the field of view follows it. */
  private knobDrags(mark: CameraMark): void {
    const drag = new PointerDragBehavior({ dragAxis: new Vector3(1, 0, 0) });
    drag.useObjectOrientationForDragging = true;
    drag.moveAttached = false;
    let half = 0;
    drag.onDragStartObservable.add(() => {
      this.dragging = true;
      half = mark.knob.position.x;
    });
    drag.onDragObservable.add((event) => {
      half = Math.min(
        halfWidthOf(WIDEST),
        Math.max(halfWidthOf(NARROWEST), half + event.dragDistance),
      );
      mark.widen(fovOfHalfWidth(half), mark.place?.aspect ?? 0.75);
    });
    drag.onDragEndObservable.add(() => {
      this.moved();
    });
    mark.knob.addBehavior(drag);
  }

  private tapped(mesh: AbstractMesh | null): void {
    if (!this.editable) {
      return;
    }
    const mark = [...this.marks.values()].find((each) => each.box === mesh || each.knob === mesh);
    if (mark && mark === this.picked && mesh === mark.box) {
      this.pick(null);
    } else if (mark || mesh) {
      this.pick(mark ?? null);
    }
  }

  /** Picks a camera to correct: handles on it, and its knob shown; none for null. */
  private pick(mark: CameraMark | null): void {
    this.picked?.knob.setEnabled(false);
    this.picked = mark;
    mark?.knob.setEnabled(true);
    const other = mark && mark.id !== "" ? mark.node : null;
    this.move.attachedNode = other;
    this.turn.attachedNode = other;
    this.on.picked(mark?.id ?? null);
  }

  /** Hands on where the picked camera was dragged to. */
  private moved(): void {
    this.dragging = false;
    const place = this.picked?.read();
    if (this.picked && place) {
      this.on.moved({ id: this.picked.id, place });
    }
  }
}
