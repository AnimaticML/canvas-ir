// A World open in the editor: its authoring document, its preview, its name,
// and the source last saved, with what the preview cannot show.
import type { AuthoringDocument } from "@canvas-ir/world-example/authoring";
import { createPreview } from "./preview";

export interface OpenedWorld {
  readonly authoring: AuthoringDocument;
  readonly name: string;
}

export function openWorld({ authoring, name }: OpenedWorld) {
  const preview = createPreview(authoring.world);
  return { authoring, preview, name, savedSource: authoring.exportSource() };
}

export function previewNotice({ authoring, preview }: ReturnType<typeof openWorld>): string {
  const missing = preview.unsupported.map(({ id, kind }) => `${id} (${kind})`);
  const notes: string[] = [];
  if (missing.length) {
    notes.push(`Unsupported preview components: ${missing.join(", ")}.`);
  }
  const opaque = [...authoring.world.opaque.values()].map(({ id, tag }) => `<${tag}> ${id}`);
  if (opaque.length) {
    notes.push(`Kept without editing: ${opaque.join(", ")}.`);
  }
  if (authoring.world.resources.size) {
    notes.push("External resources are kept in the file. The preview shows placeholders.");
  }
  if ([...authoring.world.entities.values()].some((entity) => entity.parameters !== undefined)) {
    notes.push("Component parameters are kept in the file.");
  }
  return notes.join(" ");
}
