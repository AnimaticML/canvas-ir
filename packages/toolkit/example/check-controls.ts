// The cards example's controls card: a layer over the board whose widgets call back into the page, which commits; the
// page's own knob and round button on the toolkit's behaviours; and a connector that holds on to the cards it joins.
import type { Check } from "./check-harness";
import { mouseDrag } from "./check-harness";
import { cardsReader } from "./check-cards";

interface More {
  readonly cards: number;
  readonly bend: number;
  readonly controls: { x: number; y: number };
  readonly at: { x: number; y: number };
  readonly link: { x: number; y: number; width: number; height: number } | null;
}

const more = (check: Check): Promise<More> =>
  check.page.evaluate(() => {
    const { example } = window;
    return {
      cards: example.doc.cards.length,
      bend: example.doc.bend,
      controls: example.doc.controls,
      at: example.controls.position,
      link: example.scene.bounds("board/link:idea-sketch"),
    };
  });

/** Where things were when the controls card's checks began. */
interface Start {
  readonly more: More;
  readonly history: number;
}

type Reader = ReturnType<typeof cardsReader>;

const addAndBend = async (check: Check, read: Reader, start: Start) => {
  const { controls } = start.more;
  // "Add a card" is 12 px into the card's content, under its 38 px title.
  const add = await read.screen(controls.x + 110, controls.y + 38 + 27);
  await check.page.mouse.click(add.x, add.y);
  check.expect(
    (await more(check)).cards === start.more.cards + 1 &&
      (await read.state()).history === start.history + 1,
    "a button on the controls card adds a card through the page's commit",
  );
  // Dragging the bend slider across is one step to undo, and the connectors are drawn again bowed the other way.
  const from = await read.screen(controls.x + 12 + 72 + 2, controls.y + 38 + 68);
  const to = await read.screen(controls.x + 12 + 196 - 52 + 20, controls.y + 38 + 68);
  await mouseDrag(check.page, from, { x: to.x - from.x, y: to.y - from.y, steps: 6 });
  const after = await more(check);
  check.expect(
    after.bend === 0.5 && (await read.state()).history === start.history + 2,
    "the bend slider sets the document's bend, as one step",
  );
  check.expect(
    JSON.stringify(after.link) !== JSON.stringify(start.more.link),
    "the connectors are drawn again for the new bend",
  );
};

const knobAndButton = async (check: Check, read: Reader, start: Start) => {
  // The knob and the round button are the page's own drawing on the toolkit's behaviours: dragging the knob up turns
  // it by how far the drag went, wherever it began, and the slider follows; the round button straightens the
  // connectors.
  const { page, expect } = check;
  const { controls } = start.more;
  const knob = await read.screen(controls.x + 40, controls.y + 38 + 122);
  const turn = async (dy: number, dx = 0) => {
    await mouseDrag(page, { x: knob.x + dx, y: knob.y }, { x: 0, y: dy });
    return (await more(check)).bend;
  };
  const down40 = await turn(40);
  const up20 = await turn(-20, 6);
  const slider = await page.evaluate(
    () => window.example.controls.get<{ value: number }>("bend")?.state.value,
  );
  expect(
    Math.abs(down40 - 0.1) < 1e-9 && Math.abs(up20 - 0.3) < 1e-9 && slider === up20,
    `the knob turns by how far it is dragged, from where it was (${String(down40)}, then ${String(up20)}), and the slider follows`,
  );
  const round = await read.screen(controls.x + 196 - 40 + 12, controls.y + 38 + 122);
  await page.mouse.click(round.x, round.y);
  expect((await more(check)).bend === 0, "the round button straightens the connectors");
  const mirrored = await page.evaluate(() =>
    Array.from(document.querySelectorAll("[role=slider], [role=button]"), (element) =>
      element.getAttribute("aria-label"),
    ),
  );
  expect(
    mirrored.includes("Bend knob") && mirrored.includes("Straighten"),
    "both are in the accessibility mirror, as a slider and a button",
  );
};

const undoKnob = async (check: Check, read: Reader, history: number) => {
  // The page keeps a run of bend changes as one step, so undo straightens back to where the knob left it.
  await check.page.keyboard.press("Control+z");
  const { bend } = await more(check);
  check.expect(
    Math.abs(bend - 0.3) < 1e-9 && (await read.state()).history === history,
    `undo puts back what the knob set (${String(bend)})`,
  );
};

const moveCard = async (check: Check, read: Reader, start: Start) => {
  // The card's frame drags it over the board; the move is committed when the drag ends, and undo puts it back.
  const { controls } = start.more;
  const frame = await read.screen(controls.x + 60, controls.y + 18);
  await mouseDrag(check.page, frame, { x: 60, y: 40 });
  const moved = await more(check);
  check.expect(
    moved.controls.x > controls.x + 20 &&
      moved.at.x === moved.controls.x &&
      (await read.state()).history === start.history + 3,
    "dragging the controls card commits its new place once",
  );
  await check.page.keyboard.press("Control+z");
  const back = await more(check);
  check.expect(
    back.controls.x === controls.x && back.at.x === controls.x && back.at.y === controls.y,
    "undo puts the controls card back",
  );
};

const followCard = async (check: Check, read: Reader) => {
  // A connector holds on to the cards it joins: when a card moves, the arrow is drawn edge to edge again.
  const before = (await more(check)).link;
  const sketch = await read.card("sketch");
  const bar = await read.screen(sketch.x + 60, sketch.y + 14);
  await mouseDrag(check.page, bar, { x: 0, y: 120 });
  const after = (await more(check)).link;
  check.expect(
    !!before && !!after && after.y + after.height > before.y + before.height + 40,
    "a connector follows the card it holds",
  );
};

export const checkControls = async (check: Check): Promise<void> => {
  const read = cardsReader(check);
  // Back to where the view started, so the card is on screen.
  await check.page.evaluate(() => {
    window.example.viewport.set({ zoom: 1, x: 40, y: 40 });
  });
  await check.page.waitForTimeout(50);
  const start = { more: await more(check), history: (await read.state()).history };
  await addAndBend(check, read, start);
  const knobHistory = (await read.state()).history;
  await knobAndButton(check, read, start);
  await undoKnob(check, read, knobHistory);
  await moveCard(check, read, start);
  await followCard(check, read);
};
