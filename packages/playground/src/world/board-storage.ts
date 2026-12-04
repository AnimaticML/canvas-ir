import { emptyLayout, openBoardLayout, readLegacyLayout, saveBoardLayout } from "./board-layout";
import type { Layout } from "./board-layout";

const worldKey = "canvasIrPlaygroundWorld";

const layoutKey = "canvasIrLayout";

export class BoardStorage {
  constructor(
    private readonly storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">,
    private readonly fixture?: { key: string; layout: () => Layout },
  ) {}

  read(): Layout {
    try {
      const source = this.storage().getItem(this.fixture?.key ?? worldKey);
      if (source !== null) {
        return openBoardLayout(source);
      }
    } catch {
      // Try the original browser layout after an unreadable World save.
    }
    if (this.fixture) {
      return this.fixture.layout();
    }
    try {
      return readLegacyLayout(this.storage().getItem(layoutKey));
    } catch {
      return emptyLayout();
    }
  }

  write(layout: Layout): void {
    this.storage().setItem(this.fixture?.key ?? worldKey, saveBoardLayout(layout));
  }

  clear(): void {
    const storage = this.storage();
    storage.removeItem(this.fixture?.key ?? worldKey);
    if (this.fixture) {
      return;
    }
    storage.removeItem(layoutKey);
  }
}
