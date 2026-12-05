// What the Text (T), Callout (K), and Step (N) tools do in the editor (TASK-12), kept out
// of editor.ts so it stays readable and the decisions can be tested without a window.
//
// - Text: click to start typing at that point; click an existing text box or callout to
//   edit its text.
// - Callout: drag from the thing to point at to where the bubble should go, then type.
//   A plain click puts the bubble above and to the right of the point, or edits the
//   text box or callout under the pointer.
// - Step: click to drop the next numbered circle.
// With Select, double-click a text box or callout to edit it; drag a callout's tail tip
// to re-aim it. Font size (toolbar) sets the size of all three, in image pixels.

import { hitTest } from './geometry.ts';
import {
  LABEL_FONT_FAMILY,
  LABEL_FONT_WEIGHT,
  contrastingTextColor,
  labelBox,
  layoutText,
  newCallout,
  newStepAt,
  newTextAt,
  textOrigin,
} from './labels.ts';
import {
  type Annotation,
  type Box,
  type EditsDocument,
  type LabelAnnotation,
  type Point,
  type Style,
  type TextualAnnotation,
  addAnnotation,
  clampFontSize,
  DEFAULT_FONT_SIZE,
  isBlankText,
  isLabelAnnotation,
  isTextualAnnotation,
  newAnnotationId,
  removeAnnotation,
  replaceAnnotation,
} from './model.ts';
import type { TextFieldPlacement } from './text-field.ts';
import { type Viewport, imageToScreen } from './viewport.ts';

export type LabelTool = 'text' | 'callout' | 'step';
/** A label not placed yet: its kind, style, and font size are known, its position is not. */
export type LabelTemplate = LabelAnnotation;

export function isLabelTool(tool: string): tool is LabelTool {
  return tool === 'text' || tool === 'callout' || tool === 'step';
}

export function newLabelTemplate(kind: LabelTool, style: Style, fontSize: number): LabelTemplate {
  const common = { id: newAnnotationId(), x: 0, y: 0, fontSize, style: { ...style } };
  if (kind === 'step') return { ...common, kind };
  if (kind === 'text') return { ...common, kind, text: '' };
  return { ...common, kind, text: '', tail: { x: 0, y: 0 } };
}

// ---- Typing ----

/** A text box or callout being typed into. `isNew` labels are not in the document yet. */
export interface TextEdit {
  annotation: TextualAnnotation;
  isNew: boolean;
}

/** The document as shown while typing: with the label's current text. */
export function withTextEdit(document: EditsDocument, edit: TextEdit | null): EditsDocument {
  if (!edit) return document;
  return edit.isNew ? addAnnotation(document, edit.annotation) : replaceAnnotation(document, edit.annotation);
}

/**
 * The document after typing ends. Text that is empty (or only spaces) removes the label,
 * or never adds it when it was new, so there are no invisible labels to trip over.
 */
export function applyTextEdit(document: EditsDocument, edit: TextEdit): EditsDocument {
  if (isBlankText(edit.annotation.text)) {
    return edit.isNew ? document : removeAnnotation(document, edit.annotation.id);
  }
  return withTextEdit(document, edit);
}

/** The topmost text box or callout under `point`, ready to edit. */
export function textEditAt(document: EditsDocument, point: Point, tolerance: number): TextEdit | null {
  const annotations = document.annotations;
  for (let index = annotations.length - 1; index >= 0; index--) {
    const annotation = annotations[index];
    if (isTextualAnnotation(annotation) && hitTest(annotation, point, tolerance)) {
      return { annotation, isNew: false };
    }
  }
  return null;
}

export type PlaceAction = { kind: 'edit'; edit: TextEdit } | { kind: 'add'; annotation: Annotation };

/**
 * Decides what a click (or, for callouts, a drag from `start` to `end`) with a label tool
 * does. Pure, so it is unit tested.
 */
export function placeLabel(
  document: EditsDocument,
  template: LabelTemplate,
  start: Point,
  end: Point,
  dragged: boolean,
  tolerance: number,
): PlaceAction {
  if (template.kind === 'step') return { kind: 'add', annotation: newStepAt(template, start) };
  if (template.kind === 'callout' && dragged) {
    return { kind: 'edit', edit: { annotation: newCallout(template, start, end), isNew: true } };
  }
  const existing = textEditAt(document, start, tolerance);
  if (existing) return { kind: 'edit', edit: existing };
  const annotation = template.kind === 'text' ? newTextAt(template, start) : newCallout(template, start);
  return { kind: 'edit', edit: { annotation, isNew: true } };
}

/** The callout shown while dragging out a new one. */
export const calloutPreview = (template: LabelTemplate, target: Point, bubblePoint: Point): Annotation =>
  template.kind === 'callout' ? newCallout(template, target, bubblePoint) : template;

// ---- Display helpers ----

/** The dashed selection box for labels; null for other kinds. */
export function selectionOutline(annotation: Annotation): Box | null {
  return isLabelAnnotation(annotation) ? labelBox(annotation) : null;
}

/** Where the text field goes so its lines sit on the drawn text, at the current zoom. */
export function textFieldPlacement(annotation: TextualAnnotation, viewport: Viewport): TextFieldPlacement {
  const layout = layoutText(annotation.text, annotation.fontSize);
  const scale = viewport.scale; // CSS pixels per image pixel
  // Room for the next character, so typing never scrolls the field.
  const spare = annotation.fontSize;
  return {
    topLeft: imageToScreen(viewport, textOrigin(annotation)),
    fontSize: annotation.fontSize * scale,
    lineHeight: layout.lineHeight * scale,
    width: (layout.width + spare) * scale,
    height: layout.height * scale,
    fontFamily: LABEL_FONT_FAMILY,
    fontWeight: LABEL_FONT_WEIGHT,
    caretColor: annotation.kind === 'callout' ? contrastingTextColor(annotation.style.color) : annotation.style.color,
  };
}

/** Shows `size` in the font size list, adding it if it is not one of the presets. */
export function showFontSize(select: HTMLSelectElement, size: number): void {
  const value = String(size);
  if (![...select.options].some((option) => option.value === value)) select.add(new Option(value, value));
  select.value = value;
}

// ---- Remembering the font size ----

// The colour and width are remembered in settings.json through Rust (TASK-9). The font
// size is kept in the WebView's localStorage instead, which every editor window shares,
// to keep this task to the front end. It could move into settings.json later.
const FONT_SIZE_KEY = 'editor.fontSize';

export function loadDefaultFontSize(): number {
  try {
    const saved = Number(globalThis.localStorage?.getItem(FONT_SIZE_KEY));
    return saved > 0 ? clampFontSize(saved) : DEFAULT_FONT_SIZE;
  } catch {
    return DEFAULT_FONT_SIZE;
  }
}

export function saveDefaultFontSize(size: number): number {
  const clamped = clampFontSize(size);
  try {
    globalThis.localStorage?.setItem(FONT_SIZE_KEY, String(clamped));
  } catch {
    // Storage unavailable: the size still applies for this window.
  }
  return clamped;
}
