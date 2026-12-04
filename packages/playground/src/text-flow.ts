export const WRAPPED_SAMPLE = "Text around shapes";

export const FLOW_MARGIN_CONTROL = "wrapped-text-margin";

export const FLOW_SIZE_CONTROL = "wrapped-text-size";

export interface TextFlow {
  readonly margin: number;
  readonly fontSize: number;
}

export const DEFAULT_TEXT_FLOW: TextFlow = { margin: 8, fontSize: 14 };

function validateSize(fontSize: unknown): number {
  if (
    typeof fontSize !== "number" ||
    !Number.isInteger(fontSize) ||
    fontSize < 12 ||
    fontSize > 20
  ) {
    throw new Error("Text flow font size must be an integer between 12 and 20");
  }
  return fontSize;
}

export function validateTextFlow({ margin, fontSize }: { margin: unknown; fontSize: unknown }) {
  if (typeof margin !== "number" || !Number.isFinite(margin) || margin < 0 || margin > 24) {
    throw new Error("Text flow margin must be between 0 and 24");
  }
  return { margin, fontSize: validateSize(fontSize) };
}
