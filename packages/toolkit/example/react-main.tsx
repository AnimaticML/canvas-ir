// The board in a React app: `useBoard` makes it when the stage mounts and disposes it when it unmounts.
import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { bindTheme, systemTheme } from "@canvas-ir/toolkit/theme";
import type { Board } from "../src/board";
import { BoardStage, useBoard } from "../src/react";
import { present } from "../src/nth";

const theme = systemTheme();

bindTheme(document.documentElement, theme);

const log: string[] = [];

const handle: { log: string[]; board: Board | null } = { log, board: null };

declare global {
  interface Window {
    reactExample: typeof handle;
  }
}

window.reactExample = handle;

const Sketch = () => {
  const { refs, board } = useBoard({
    board: { theme },
    layer: { theme },
    setup: (board) => {
      log.push("setup");
      board.drawGroup("hello", (ctx) => {
        ctx.fillStyle = "#2563eb";
        ctx.fillRect(80, 80, 160, 100);
      });
      return () => {
        log.push("cleanup");
        handle.board = null;
      };
    },
  });
  useEffect(() => {
    if (board) {
      handle.board = board;
    }
  }, [board]);
  return <BoardStage refs={refs} style={{ position: "fixed", inset: "40px 0 0 0" }} />;
};

const App = () => {
  const [open, setOpen] = useState(true);
  return (
    <>
      <header>
        <strong>Toolkit in React</strong>
        <button
          id="toggle"
          onClick={() => {
            setOpen((flag) => !flag);
          }}
        >
          {open ? "Close the board" : "Open the board"}
        </button>
      </header>
      {open && <Sketch />}
    </>
  );
};

createRoot(present(document.getElementById("root"))).render(<App />);
