import { emptyLayout, openBoardLayout, readLegacyLayout, saveBoardLayout } from "./board-layout";
import type { Layout } from "./board-layout";

const worldKey = "canvasIrPlaygroundWorld";

const layoutKey = "canvasIrLayout";

export class BoardStorage {
  constructor(
    private readonly storage: () => Pick<Storage, "getItem" | "setItem" | "removeItem">,
  ) {}

  read(): Layout {
    try {
      const source = this.storage().getItem(worldKey);
      if (source !== null) {
        return openBoardLayout(source);
      }
    } catch {
      // Try the original browser layout after an unreadable World save.
    }
    try {
      return readLegacyLayout(this.storage().getItem(layoutKey));
    } catch {
      return emptyLayout();
    }
  }

  write(layout: Layout): void {
    this.storage().setItem(worldKey, saveBoardLayout(layout));
  }

  clear(): void {
    const storage = this.storage();
    storage.removeItem(worldKey);
    storage.removeItem(layoutKey);
  }
}
