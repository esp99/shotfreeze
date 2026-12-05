// The text field used while typing into a text box or callout (TASK-12).
//
// It is a <textarea> laid exactly over the label on the canvas, with see-through text:
// the canvas keeps drawing the label as it will be saved and exported (render.ts), and
// the textarea only provides the caret, selection, and keyboard input. Both lay out
// lines the same way (same font, line height, no wrapping), so the caret sits on the
// drawn text.
//
// Enter starts a new line. Esc, Ctrl+Enter, clicking elsewhere, or anything else that
// takes the focus away finishes editing.

import type { Point } from './model.ts';

export interface TextFieldPlacement {
  /** Top-left of the first line, in CSS pixels relative to the stage. */
  topLeft: Point;
  /** Font size, line height, width, and height in CSS pixels at the current zoom. */
  fontSize: number;
  lineHeight: number;
  width: number;
  height: number;
  /** CSS font family and weight, matching the canvas drawing. */
  fontFamily: string;
  fontWeight: number;
  caretColor: string;
}

export class TextField {
  private editing = false;
  private readonly element: HTMLTextAreaElement;
  private readonly onInput: (text: string) => void;
  private readonly onFinish: () => void;

  constructor(element: HTMLTextAreaElement, onInput: (text: string) => void, onFinish: () => void) {
    this.element = element;
    this.onInput = onInput;
    this.onFinish = onFinish;
    element.addEventListener('input', () => {
      if (this.editing) this.onInput(this.text);
    });
    element.addEventListener('keydown', (event) => {
      // Keep every key to the text field: the editor's single-letter shortcuts must not fire.
      event.stopPropagation();
      if (event.key === 'Escape' || (event.key === 'Enter' && (event.ctrlKey || event.metaKey))) {
        event.preventDefault();
        if (this.editing) this.onFinish();
      }
    });
    // Losing focus (clicking a toolbar control, switching windows) finishes editing.
    // Switching windows also blurs, which is fine: the text is kept, not lost.
    element.addEventListener('blur', () => {
      if (this.editing) this.onFinish();
    });
  }

  get active(): boolean {
    return this.editing;
  }

  /** The typed text, with Windows line endings (from pasting) turned into `\n`. */
  get text(): string {
    return this.element.value.replace(/\r\n?/g, '\n');
  }

  open(text: string): void {
    this.editing = true;
    this.element.value = text;
    this.element.hidden = false;
    // preventScroll: focusing must not scroll the stage; the field is placed already.
    this.element.focus({ preventScroll: true });
    // Put the caret at the end, ready to add to existing text.
    this.element.setSelectionRange(text.length, text.length);
  }

  close(): void {
    // Clear the flag first: hiding a focused element fires `blur`, which must not
    // finish a second time.
    this.editing = false;
    this.element.hidden = true;
  }

  place(placement: TextFieldPlacement): void {
    const style = this.element.style;
    style.left = `${placement.topLeft.x}px`;
    style.top = `${placement.topLeft.y}px`;
    style.width = `${Math.max(placement.width, 1)}px`;
    style.height = `${Math.max(placement.height, placement.lineHeight)}px`;
    style.fontSize = `${placement.fontSize}px`;
    style.lineHeight = `${placement.lineHeight}px`;
    style.fontFamily = placement.fontFamily;
    style.fontWeight = String(placement.fontWeight);
    style.caretColor = placement.caretColor;
    // The field is always sized to fit its text, so it should never be scrolled inside.
    this.element.scrollTop = 0;
    this.element.scrollLeft = 0;
  }
}

/** Whether a key press is aimed at a control the user types into, where the editor's
 * shortcuts (letters, Delete, Ctrl+Z) must not fire. */
export function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLSelectElement ||
    target instanceof HTMLTextAreaElement ||
    target.isContentEditable
  );
}
