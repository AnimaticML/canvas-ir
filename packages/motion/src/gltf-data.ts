// The binary part of a .gltf file (gltf.ts): numbers laid end to end, each run a buffer view and an accessor.
const FLOAT = 5126;

interface Accessor {
  readonly bufferView: number;
  readonly componentType: number;
  readonly count: number;
  readonly type: "SCALAR" | "VEC3" | "VEC4" | "MAT4";
  readonly min?: number[];
  readonly max?: number[];
}

/** The binary data, laid end to end, each part a buffer view and an accessor. */
export class Data {
  readonly parts: Float32Array[] = [];

  readonly views: { buffer: 0; byteOffset: number; byteLength: number }[] = [];

  readonly accessors: Accessor[] = [];

  private length = 0;

  add(
    values: readonly number[],
    type: Accessor["type"],
    range?: { min: number[]; max: number[] },
  ): number {
    const part = new Float32Array(values);
    const width = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[type];
    this.views.push({ buffer: 0, byteOffset: this.length, byteLength: part.byteLength });
    this.accessors.push({
      bufferView: this.views.length - 1,
      componentType: FLOAT,
      count: values.length / width,
      type,
      ...(range ?? {}),
    });
    this.parts.push(part);
    this.length += part.byteLength;
    return this.accessors.length - 1;
  }

  /** All of it as a base64 data URI. */
  uri(): { uri: string; byteLength: number } {
    const bytes = new Uint8Array(this.length);
    let at = 0;
    for (const part of this.parts) {
      bytes.set(new Uint8Array(part.buffer), at);
      at += part.byteLength;
    }
    let text = "";
    for (const byte of bytes) {
      text += String.fromCharCode(byte);
    }
    return { uri: `data:application/octet-stream;base64,${btoa(text)}`, byteLength: this.length };
  }
}
