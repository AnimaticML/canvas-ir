import interviewSource from "@canvas-ir/world-document/interview.world" with { type: "text" };
import sequenceSource from "@canvas-ir/world-example/interview.sequence" with { type: "text" };
import { createInterview, openSequenceSource } from "@canvas-ir/world-example";
import { bindReview, frames, report, svgFrames } from "./ui";

type Interview = ReturnType<typeof createInterview>;

async function renderDocument(interview: Interview, roundTrip: string): Promise<void> {
  const entityId = "guest";
  const [shot, reverse] = await Promise.all([
    interview.capture({ occurrenceId: "shot", parentSeconds: 1, entityId }),
    interview.capture({ occurrenceId: "reverse-shot", parentSeconds: 5.5, entityId }),
  ]);
  frames(...svgFrames(shot, "Shot"), ...svgFrames(reverse, "Reverse shot"));
  const { id, entities, views } = interview.world;
  report({
    document: id,
    guest: entities.get(entityId)?.worldPosition,
    table: entities.get("table")?.position,
    cameras: Object.fromEntries([...views].map(([id, view]) => [id, view.cameraId])),
    roundTrip,
  });
}

export function mountDocument(): void {
  const interview = createInterview(interviewSource, openSequenceSource(sequenceSource));
  interview.execution.advanceTo(1);
  let roundTrip = "Ready to save and reopen";

  function reopen(): void {
    const saved = JSON.stringify(interview.save());
    const decoded: unknown = JSON.parse(saved);
    interview.reopen(decoded);
    if (JSON.stringify(interview.save()) !== saved) {
      throw new Error("Reopened authoring data differs from the saved document");
    }
    roundTrip = "Saved JSON reopened with identical authored data";
  }

  bindReview(
    {
      "move-table": () => {
        interview.move("table", { x: 0.3, y: 0, z: 0 });
      },
      "assign-camera": () => {
        interview.camera("reverse-shot", "camera-a");
      },
      "undo-edit": () => {
        interview.undo();
      },
      "reopen-document": reopen,
    },
    () => renderDocument(interview, roundTrip),
  );
}
