// The motion lab's scene as a World file (canvas-ir.motion-scene@1): the
// character shown, as a `character` element whose resource is its model, with
// a `motion` child whose resource is the take it plays (its media type and the
// digest of the saved take) and a `face` child when the face is driven. The
// take stays its own file; the scene only refers to it, and a take whose
// content differs from the digest is refused.
import {
  ResourceLoader,
  digestOf,
  openWorldJson,
  openWorldSource,
  projectWorld,
  worldSchema,
  worldToSource,
} from "@canvas-ir/world-document";
import type { ComponentDeclaration, WorldResource } from "@canvas-ir/world-document";
import { characterV1, charactersOf, faceV1, motionV1 } from "@canvas-ir/world-example/character";
import type { Character, FaceValue, MotionValue } from "@canvas-ir/world-example/character";

const PROFILE = "canvas-ir.motion-scene@1";

/** The characters this page has, by the file name of their model. */
export const FIGURES = { mannequin: "mannequin.glb", robot: "robot.glb" } as const;

export type Figure = keyof typeof FIGURES;

/** A take as a resource: its file name and the digest of its content. */
export interface TakeFile {
  readonly uri: string;
  readonly digest: string;
}

export interface MotionScene {
  readonly figure: Figure;
  readonly height?: number;
  readonly motion?: MotionValue & { readonly take: TakeFile };
  readonly face?: FaceValue;
}

/** The resource a saved take is: named by `name`, with the digest of `text`. */
export async function takeFile(name: string, text: string): Promise<TakeFile> {
  return { uri: name, digest: await digestOf(new TextEncoder().encode(text)) };
}

function pin(id: string, { name, declaration, implementation }: ComponentDeclaration) {
  return { tag: "component", id, props: { name, declaration, implementation }, content: [] };
}

function element(id: string, kind: string, props: Readonly<Record<string, unknown>>) {
  return {
    tag: "entity",
    id,
    props: { kind, component: `pin:${kind}`, position: { x: 0, y: 0, z: 0 }, ...props },
    content: [] as unknown[],
  };
}

function resources({ figure, motion }: MotionScene) {
  const model = { uri: FIGURES[figure], type: "model/gltf-binary" };
  const take = motion && {
    uri: motion.take.uri,
    type: "application/json",
    digest: motion.take.digest,
  };
  return [
    { tag: "resource", id: "model", props: model, content: [] },
    ...(take ? [{ tag: "resource", id: "take", props: take, content: [] }] : []),
  ];
}

function characterNode(scene: MotionScene) {
  const character = element("character", "character", {
    resource: "model",
    parameters: scene.height === undefined ? {} : { height: scene.height },
  });
  if (scene.motion) {
    const { start, rate, loop, person } = scene.motion;
    const value = { start, rate, loop, ...(person !== undefined && { person }) };
    character.content.push(
      element("character/motion", "motion", { resource: "take", parameters: value }),
    );
  }
  if (scene.face) {
    character.content.push(element("character/face", "face", { parameters: scene.face }));
  }
  return character;
}

/** The scene as a World file. */
export function motionSceneSource(scene: MotionScene): string {
  const table = openWorldJson({
    schemaId: worldSchema.id,
    schemaVersion: worldSchema.version,
    root: {
      tag: "world",
      id: "motion-scene",
      props: { version: worldSchema.version, space: "3d", profile: PROFILE, units: "m", y: "up" },
      content: [
        pin("pin:character", characterV1),
        pin("pin:motion", motionV1),
        pin("pin:face", faceV1),
        ...resources(scene),
        characterNode(scene),
      ],
    },
  });
  if (!table.ok) {
    throw new Error(table.diagnostics.map(({ message }) => message).join("\n"));
  }
  return worldToSource(table.value);
}

function figureOf(model: WorldResource): Figure {
  const name = model.uri.split("/").pop();
  const figure = (Object.keys(FIGURES) as Figure[]).find((key) => FIGURES[key] === name);
  if (!figure) {
    throw new Error(`This page has no character ${model.uri}`);
  }
  return figure;
}

/** Reads a scene from a World file; the take it plays is named, not loaded (see `loadTakeFile`). */
export function readMotionScene(source: string): MotionScene {
  const table = openWorldSource(source);
  const world = table.ok ? projectWorld(table.value) : table;
  if (!world.ok) {
    throw new Error(world.diagnostics.map(({ message }) => message).join("\n"));
  }
  if (world.value.profile !== PROFILE) {
    throw new Error(`Expected a ${PROFILE} scene`);
  }
  const [character, ...more] = charactersOf(world.value);
  if (!character || more.length) {
    throw new Error("A motion scene shows one character");
  }
  return sceneOf(character);
}

function sceneOf({ model, motion, face, value }: Character): MotionScene {
  const take = { uri: motion?.take.uri ?? "", digest: motion?.take.digest ?? "" };
  return {
    figure: figureOf(model),
    ...(value.height !== undefined && { height: value.height }),
    ...(motion && { motion: { ...motion.value, take } }),
    ...(face && { face: face.value }),
  };
}

/**
 * The content of a scene's take, from the files the person chose, by name.
 * It must match the digest the scene was saved with.
 */
export async function loadTakeFile(take: TakeFile, files: readonly File[]): Promise<string> {
  const loader = new ResourceLoader(async (uri) => {
    const file = files.find(({ name }) => name === uri);
    return file
      ? { status: 200, bytes: new Uint8Array(await file.arrayBuffer()) }
      : { status: 404 };
  });
  const resource = { id: "take", uri: take.uri, ...(take.digest && { digest: take.digest }) };
  const ready = await loader.load(resource);
  if (ready.state === "ready") {
    return new TextDecoder().decode(ready.bytes);
  }
  if (ready.state === "mismatch") {
    throw new Error(`${take.uri} is not the take this scene was saved with`);
  }
  throw new Error(`Choose ${take.uri} together with the scene`);
}
