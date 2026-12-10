import { expect, test } from "bun:test";
import { openWorldSource, projectWorld } from "@canvas-ir/world-document";
import { charactersOf } from "../src/character-components";

function entity(id: string, pin: string, { data, extra = "" }: { data: object; extra?: string }) {
  const json = JSON.stringify({ position: { x: 0, y: 0, z: 0 }, ...data });
  return `<entity id="${id}" kind="${pin}" component="pin:${pin}"${extra}><script type="application/json">${json}</script>`;
}

const source = `<world id="stage" version="3" space="3d" units="m" y="up">
<component id="pin:character" name="canvas-ir.character" declaration="1.0.0" />
<component id="pin:motion" name="canvas-ir.motion" declaration="1.0.0" />
<component id="pin:face" name="canvas-ir.face" declaration="1.0.0" />
<resource id="robot" uri="robot.glb" type="model/gltf-binary" />
<resource id="wave" uri="wave.json" type="application/json" digest="sha256-qv09If9kHpLmJ6W+XyZ/adBK8XeNNt/Bw3SCOFMny/w=" />
${entity("actor", "character", { data: { parameters: { height: 1.7 } }, extra: ' resource="robot"' })}
${entity("actor/motion", "motion", { data: { parameters: { start: 0.5, rate: 1, loop: true } }, extra: ' resource="wave"' })}</entity>
${entity("actor/face", "face", { data: { parameters: { from: "motion", weights: { smile: 0.4 } } } })}</entity>
</entity>
</world>`;

function world(text: string) {
  const table = openWorldSource(text);
  const snapshot = table.ok ? projectWorld(table.value) : table;
  if (!snapshot.ok) {
    throw new Error(snapshot.diagnostics.map(({ message }) => message).join("\n"));
  }
  return snapshot.value;
}

test("a character has its model, and a motion and face as children that name their take", () => {
  const [actor] = charactersOf(world(source));
  expect(actor).toMatchObject({
    value: { height: 1.7 },
    model: { uri: "robot.glb" },
    motion: {
      value: { start: 0.5, rate: 1, loop: true },
      take: { uri: "wave.json", type: "application/json" },
    },
    face: { value: { from: "motion", weights: { smile: 0.4 } } },
  });
});

test("a character part that cannot be read, or misses its resource, is refused", () => {
  expect(() => charactersOf(world(source.replace('"rate":1', '"rate":0')))).toThrow(
    "actor/motion cannot be read",
  );
  expect(() => charactersOf(world(source.replace(' resource="wave"', "")))).toThrow(
    "actor/motion must name its take as a resource",
  );
  expect(() => charactersOf(world(source.replace(' resource="robot"', "")))).toThrow(
    "actor must name its model as a resource",
  );
  expect(() =>
    charactersOf(
      world(
        source.replace(
          'name="canvas-ir.face" declaration="1.0.0"',
          'name="canvas-ir.face" declaration="2.0.0"',
        ),
      ),
    ),
  ).toThrow("actor/face cannot be read");
});

test("a motion outside a character is refused", () => {
  const loose = source.replace(
    /\$?<entity id="actor" [\s\S]*<\/entity>\n<\/entity>\n/,
    `${entity("loose", "motion", { data: { parameters: { start: 0, rate: 1, loop: false } }, extra: ' resource="wave"' })}</entity>\n`,
  );
  expect(loose).toContain('id="loose"');
  expect(() => charactersOf(world(loose))).toThrow("loose must be a child of a character");
});
