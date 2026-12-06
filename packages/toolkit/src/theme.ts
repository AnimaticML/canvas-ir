import { colorPairs } from "./color-pairs";

export { colorPairs } from "./color-pairs";

export type ColorScheme = keyof typeof colorPairs;

/** Resolved interface colors. The optional fills pair with accent and hover for text and icons. */
export interface Palette {
  readonly bg: string;
  readonly panel: string;
  readonly text: string;
  readonly muted: string;
  readonly border: string;
  readonly accent: string;
  readonly accentFill?: string;
  readonly hover: string;
  readonly hoverFill?: string;
}

const DARK_QUERY = "(prefers-color-scheme: dark)";

const SCHEMES = {
  light: {
    bg: "#f6f6f4",
    panel: "#ffffff",
    text: "#1d1d1b",
    muted: "#62625d",
    border: "#797973",
  },
  dark: {
    bg: "#171716",
    panel: "#20201f",
    text: "#ececea",
    muted: "#adb0a8",
    border: "#85857e",
  },
} as const;

export const defaultPalette = (scheme: ColorScheme): Palette => {
  const { blue, orange } = colorPairs[scheme];
  return {
    ...SCHEMES[scheme],
    accent: blue.fg,
    accentFill: blue.bg,
    hover: orange.fg,
    hoverFill: orange.bg,
  };
};

export const colorScheme = (): ColorScheme => {
  const explicit = document.documentElement.dataset["theme"];
  if (explicit === "light" || explicit === "dark") {
    return explicit;
  }
  return typeof matchMedia !== "undefined" && matchMedia(DARK_QUERY).matches ? "dark" : "light";
};

const withOverrides = (base: Palette, overrides: Partial<Palette>): Palette => {
  const { accentFill, hoverFill, ...solids } = base;
  return {
    ...solids,
    ...(overrides.accent === undefined && accentFill !== undefined ? { accentFill } : {}),
    ...(overrides.hover === undefined && hoverFill !== undefined ? { hoverFill } : {}),
    ...overrides,
  };
};

export const palette = (): Palette => {
  const style = getComputedStyle(document.documentElement);
  const optional = (key: keyof Palette, variable: string): Partial<Palette> => {
    const value = style.getPropertyValue(variable).trim();
    return value ? { [key]: value } : {};
  };
  return withOverrides(defaultPalette(colorScheme()), {
    ...optional("bg", "--bg"),
    ...optional("panel", "--panel"),
    ...optional("text", "--text"),
    ...optional("muted", "--muted"),
    ...optional("border", "--border"),
    ...optional("accent", "--accent"),
    ...optional("accentFill", "--accent-fill"),
    ...optional("hover", "--hover"),
    ...optional("hoverFill", "--hover-fill"),
  });
};

/** A host's source of resolved interface colors for cards and outlines. */
export interface Theme {
  colors(): Palette;
  /** Calls listener when the colors change and returns the cleanup function. */
  subscribe(listener: () => void): () => void;
}

export const systemTheme = (): Theme => ({
  colors: palette,
  subscribe: (listener) => {
    const query = typeof matchMedia === "undefined" ? undefined : matchMedia(DARK_QUERY);
    const observer = new MutationObserver(listener);
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ["data-theme"],
    });
    query?.addEventListener("change", listener);
    return () => {
      observer.disconnect();
      query?.removeEventListener("change", listener);
    };
  },
});

export const fixedTheme = (colors: Partial<Palette> = {}): Theme => {
  const palette = withOverrides(defaultPalette("light"), colors);
  return { colors: () => palette, subscribe: () => () => {} };
};

/** Mirrors resolved colors into CSS for a host's DOM chrome. CSS input overrides use the unprefixed names. */
export const bindTheme = (element: HTMLElement, theme: Theme): (() => void) => {
  const update = () => {
    const {
      bg: background,
      panel,
      text,
      muted,
      border,
      accent,
      accentFill,
      hover,
      hoverFill,
    } = theme.colors();
    for (const [name, value] of [
      ["bg", background],
      ["panel", panel],
      ["text", text],
      ["muted", muted],
      ["border", border],
      ["accent", accent],
      ["accent-fill", accentFill ?? panel],
      ["hover", hover],
      ["hover-fill", hoverFill ?? panel],
    ] as const) {
      element.style.setProperty(`--toolkit-${name}`, value);
    }
  };
  update();
  return theme.subscribe(update);
};

export const FONT = "system-ui, -apple-system, 'Segoe UI', sans-serif";

export const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
