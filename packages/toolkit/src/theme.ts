// Where the chrome's colors come from: the page's CSS custom properties, following its light or dark preference, or a
// fixed palette; and the fonts the toolkit draws with.
/** The page's colors, read from its CSS custom properties so the chrome follows light and dark. */
export interface Palette {
  readonly bg: string;
  readonly panel: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
  readonly accent: string;
  readonly hover: string;
}

export const palette = (): Palette => {
  const style = getComputedStyle(document.documentElement);
  const cssVar = (name: string, fallback: string): string =>
    style.getPropertyValue(name).trim() || fallback;
  return {
    bg: cssVar("--bg", "#f6f6f4"),
    panel: cssVar("--panel", "#ffffff"),
    text: cssVar("--text", "#1d1d1b"),
    muted: cssVar("--muted", "#6b6b66"),
    border: cssVar("--border", "#dcdcd6"),
    accent: cssVar("--accent", "#2563eb"),
    hover: cssVar("--hover", "#f59e0b"),
  };
};

/**
 * Where a page's colors come from, and when they change: a host passes one to its cards (and its board, for the
 * outlines), so they need not read the page's CSS. `systemTheme` follows the page's custom properties and its light or
 * dark preference; `fixedTheme` never changes.
 */
export interface Theme {
  colors(): Palette;
  /** Calls `listener` when the colors change; returns what stops it. */
  subscribe(listener: () => void): () => void;
}

export const systemTheme = (): Theme => ({
  colors: palette,
  subscribe: (listener) => {
    if (typeof matchMedia === "undefined") {
      return () => {};
    }
    const query = matchMedia("(prefers-color-scheme: dark)");
    query.addEventListener("change", listener);
    return () => {
      query.removeEventListener("change", listener);
    };
  },
});

const LIGHT: Palette = {
  bg: "#f6f6f4",
  panel: "#ffffff",
  text: "#1d1d1b",
  muted: "#6b6b66",
  border: "#dcdcd6",
  accent: "#2563eb",
  hover: "#f59e0b",
};

export const fixedTheme = (colors: Partial<Palette> = {}): Theme => {
  const palette = { ...LIGHT, ...colors };
  return { colors: () => palette, subscribe: () => () => {} };
};

export const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
