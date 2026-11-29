// Where typing comes from: one hidden textarea that takes keyboard and IME input for whichever text field (or the
// text tool) has focus; what is typed is drawn on canvas.
/** What has the keyboard while a field or the text tool is being typed into. */
export interface TextOwner {
  onInput(value: string, caret: number): void;
  /** True when the key was used, so the page's default for it is prevented. */
  onKey(e: KeyboardEvent): boolean;
  onBlur(): void;
}

/**
 * Where typing comes from for text fields and the text tool: a host passes one to its board and cards, with the
 * lifetime it chooses. `TextSink` is the toolkit's; `textSink()` is one shared by everything not given one.
 */
export interface TextInput {
  /** Whether something has the keyboard. */
  readonly active: boolean;
  /** Gives the keyboard to an owner, with `value` to edit, an input method's window opening at `at` (page pixels). */
  take(value: string, at: { x: number; y: number }, owner: TextOwner): void;
  release(): void;
}

/**
 * A hidden textarea that takes typing for the focused text field, so IME,
 * paste, mobile keyboards and selection all work; the field draws its value
 * and caret from it.
 */
export class TextSink implements TextInput {
  readonly element: HTMLTextAreaElement;

  private owner: TextOwner | null = null;

  constructor(parent: HTMLElement = document.body) {
    const t = document.createElement("textarea");
    t.setAttribute("aria-hidden", "true");
    t.tabIndex = -1;
    t.autocapitalize = "off";
    t.spellcheck = false;
    Object.assign(t.style, {
      position: "fixed",
      left: "0",
      top: "0",
      width: "1px",
      height: "1px",
      opacity: "0",
      pointerEvents: "none",
      resize: "none",
    });
    parent.append(t);
    t.addEventListener("input", () => this.owner?.onInput(t.value, t.selectionEnd));
    t.addEventListener("select", () => this.owner?.onInput(t.value, t.selectionEnd));
    t.addEventListener("keydown", (event) => {
      event.stopPropagation();
      if (this.owner?.onKey(event)) {
        event.preventDefault();
      }
      // Arrows move the caret after this event.
      requestAnimationFrame(() => this.owner?.onInput(t.value, t.selectionEnd));
    });
    t.addEventListener("blur", () => {
      const owner = this.owner;
      this.owner = null;
      owner?.onBlur();
    });
    this.element = t;
  }

  /** Whether a text field has the keyboard. */
  get active(): boolean {
    return this.owner !== null;
  }

  /** Gives the keyboard to a field, placing the textarea at `at` (page pixels) so an IME's window opens there. */
  take(value: string, at: { x: number; y: number }, owner: TextOwner): void {
    const previous = this.owner;
    this.owner = null;
    previous?.onBlur();
    this.element.value = value;
    this.element.style.left = `${String(at.x)}px`;
    this.element.style.top = `${String(at.y)}px`;
    this.owner = owner;
    this.element.focus({ preventScroll: true });
    this.element.setSelectionRange(value.length, value.length);
    owner.onInput(value, value.length);
  }

  release(): void {
    if (this.owner) {
      this.element.blur();
    }
  }

  /** Takes the textarea off the page. */
  dispose(): void {
    this.release();
    this.element.remove();
  }
}

let sink: TextSink | null = null;

export const textSink = (): TextSink => (sink ??= new TextSink());
