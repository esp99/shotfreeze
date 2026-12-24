// Annotation model and the edits.json file format.
//
// Everything here is plain data and pure functions (no DOM), so it can be tested with
// `npm test` and reused by export (TASK-14) and edited thumbnails (TASK-22).
//
// Coordinates are always in the original image's pixel space: (0, 0) is the top-left
// pixel of original.png and one unit is one image pixel, whatever the zoom or the
// display scaling. That lets export render the edits at native resolution.

/** Current edits.json format version. Bump it when the format changes, and teach
 * `parseEdits` to migrate the older versions. */
export const EDITS_VERSION = 1;

export interface Point {
  x: number;
  y: number;
}

/** An axis-aligned rectangle with non-negative width and height. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** Which ends of an arrow carry a head. */
export type ArrowHeads = 'end' | 'both' | 'none';
export const ARROW_HEADS: readonly ArrowHeads[] = ['end', 'both', 'none'];

/**
 * How an annotation looks (TASK-32). Which fields apply depends on the kind:
 * - `color` and `strokeWidth`: the outline of rectangles, ellipses, text boxes, callouts
 *   and steps, and the line of arrows and lines. A width of 0 means no outline (closed
 *   shapes and labels only; lines and arrows are at least 1 pixel wide).
 * - `fillColor` and `fillOpacity`: the inside of rectangles, ellipses, text boxes,
 *   callouts and steps. No `fillColor` means no fill.
 * - `textColor`: the text of text boxes and callouts, and the number of steps.
 * - `arrowHeads`: arrows only.
 *
 * The optional fields keep edits.json at format version 1: files from before TASK-32 have
 * only `color`, `strokeWidth` and sometimes `fill`, and `styleFor` turns those into the
 * explicit form with the same look. Annotations in memory always carry the explicit form.
 */
export interface Style {
  /** Outline or line colour, as `#rrggbb`. */
  color: string;
  /** Outline or line width in image pixels; 0 = no outline. */
  strokeWidth: number;
  /** Fill colour as `#rrggbb`; absent means not filled. */
  fillColor?: string;
  /** How opaque the fill is, 0 (invisible) to 1 (solid). Absent means 1. */
  fillOpacity?: number;
  /** Text colour of labels. Its absence marks a label saved before TASK-32 (see `styleFor`). */
  textColor?: string;
  /** Arrow heads; absent means a head at the end. */
  arrowHeads?: ArrowHeads;
  /**
   * Before TASK-32: a rectangle or ellipse filled solid with `color`. Only read from old
   * files and older remembered styles; `styleFor` turns it into `fillColor`.
   */
  fill?: boolean;
}

export const DEFAULT_STYLE: Style = { color: '#e5484d', strokeWidth: 4 };
/** Thinnest outline: 0 means none. Lines and arrows use `MIN_LINE_WIDTH` instead. */
export const MIN_STROKE_WIDTH = 0;
export const MIN_LINE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 64;

/**
 * Annotations come in two geometric families, so later tools can reuse the same
 * selection, move, and resize behaviour:
 * - box annotations are defined by a rectangle (rectangle, ellipse; blur, pixelate,
 *   highlight, text, and callouts later),
 * - segment annotations by two end points (arrow, line).
 */
export type BoxKind = 'rectangle' | 'ellipse' | RedactionKind | 'highlight';
/** Box kinds that hide what is under them (TASK-13). See `drawingOrder` for how they layer. */
export type RedactionKind = 'blur' | 'pixelate';
export type SegmentKind = 'arrow' | 'line';

export interface BoxAnnotation extends Box {
  id: string;
  kind: BoxKind;
  style: Style;
}

export interface SegmentAnnotation {
  id: string;
  kind: SegmentKind;
  start: Point;
  end: Point;
  style: Style;
}

/**
 * Label annotations (TASK-12) carry text or a number. Their size follows from their
 * content and font size rather than from a dragged box, so they form a third family:
 * - text: free text whose top-left corner is at (x, y),
 * - callout: a speech bubble with its top-left corner at (x, y) and a pointer tail
 *   ending at `tail`,
 * - step: a numbered circle centred on (x, y). The number is not stored: it is the
 *   step's position among all steps in the document (see `stepNumbers` in labels.ts),
 *   so deleting a step, or undoing that, renumbers the others automatically.
 * `fontSize` is in image pixels. Lines in `text` are separated by `\n`.
 */
export type LabelKind = 'text' | 'callout' | 'step';

export interface TextAnnotation {
  id: string;
  kind: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  style: Style;
}

export interface CalloutAnnotation {
  id: string;
  kind: 'callout';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  tail: Point;
  style: Style;
}

export interface StepAnnotation {
  id: string;
  kind: 'step';
  x: number;
  y: number;
  fontSize: number;
  style: Style;
}

export type LabelAnnotation = TextAnnotation | CalloutAnnotation | StepAnnotation;
/** Labels whose text the user types (and can re-edit). */
export type TextualAnnotation = TextAnnotation | CalloutAnnotation;

export type Annotation = BoxAnnotation | SegmentAnnotation | LabelAnnotation;

/** The edits of one capture, as kept in memory and in undo history. */
export interface EditsDocument {
  annotations: Annotation[];
  /** The part of the original that is shown and exported, in image pixels (TASK-10).
   * Absent means no crop. Cropping never changes the original or the annotations. */
  crop?: Box;
}

/** What edits.json contains. */
export interface EditsFile {
  version: number;
  annotations: Annotation[];
  /** Optional, so files from before cropping existed still load (format version 1). */
  crop?: Box;
}

const REDACTION_KINDS: readonly string[] = ['blur', 'pixelate'];
const BOX_KINDS: readonly string[] = ['rectangle', 'ellipse', ...REDACTION_KINDS, 'highlight'];
const SEGMENT_KINDS: readonly string[] = ['arrow', 'line'];
/** Closed outline shapes (labels can be filled too, see `supportsFill`). */
const FILLABLE_KINDS: readonly string[] = ['rectangle', 'ellipse'];
/** Box kinds that always cover their whole area, so a click anywhere inside selects them. */
const FILLED_BOX_KINDS: readonly string[] = [...REDACTION_KINDS, 'highlight'];
const LABEL_KINDS: readonly string[] = ['text', 'callout', 'step'];

/** Font size limits for labels, in image pixels. */
export const DEFAULT_FONT_SIZE = 24;
export const MIN_FONT_SIZE = 6;
export const MAX_FONT_SIZE = 400;

export function isBoxAnnotation(annotation: Annotation): annotation is BoxAnnotation {
  return BOX_KINDS.includes(annotation.kind);
}

/** Whether a kind name belongs to the box family (as opposed to the segment family). */
export function isBoxKind(kind: string): kind is BoxKind {
  return BOX_KINDS.includes(kind);
}

/** Kinds with an inside that can be filled and an outline that can be switched off
 * (width 0): closed shapes and labels. */
export function supportsFill(kind: string): boolean {
  return FILLABLE_KINDS.includes(kind) || LABEL_KINDS.includes(kind);
}

/** Labels have a text colour. */
export function supportsTextColor(kind: string): boolean {
  return LABEL_KINDS.includes(kind);
}

/** Whether the annotation is drawn filled: its style asks for it and its kind allows it. */
export function isFilled(annotation: Annotation): boolean {
  return supportsFill(annotation.kind) && styleOf(annotation).fillColor !== undefined;
}

/** Blur and pixelate: annotations that hide the original pixels under their box. */
export function isRedaction(annotation: Annotation): annotation is BoxAnnotation & { kind: RedactionKind } {
  return REDACTION_KINDS.includes(annotation.kind);
}

/** Whether the annotation always covers its whole box (hit on the inside, not just the outline). */
export function isFilledBox(annotation: Annotation): boolean {
  return FILLED_BOX_KINDS.includes(annotation.kind);
}

/**
 * The order annotations are drawn in, bottom first. Blur and pixelate always sit
 * directly on the original image, below every other annotation, whatever order they
 * were drawn in: they are computed from the original's pixels, so drawing them later
 * would otherwise wipe out arrows or text underneath. Everything else keeps its
 * document order. Hit testing uses the same order so the topmost thing on screen wins.
 */
export function drawingOrder(annotations: readonly Annotation[]): Annotation[] {
  return [...annotations.filter(isRedaction), ...annotations.filter((annotation) => !isRedaction(annotation))];
}

export function isLabelAnnotation(annotation: Annotation): annotation is LabelAnnotation {
  return LABEL_KINDS.includes(annotation.kind);
}

export function isTextualAnnotation(annotation: Annotation): annotation is TextualAnnotation {
  return annotation.kind === 'text' || annotation.kind === 'callout';
}

/** Text that would show nothing (empty or only whitespace). Committing it removes the label. */
export function isBlankText(text: string): boolean {
  return text.trim() === '';
}

export function clampFontSize(size: number): number {
  if (!Number.isFinite(size)) return DEFAULT_FONT_SIZE;
  return Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, size));
}

export function emptyDocument(): EditsDocument {
  return { annotations: [] };
}

/** Whether two documents look the same: the same annotations in the same order, and the same crop. */
export function sameDocument(a: EditsDocument, b: EditsDocument): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}

export function newAnnotationId(): string {
  return globalThis.crypto.randomUUID();
}

// ---- Validation helpers ----

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

const isFiniteNumber = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);

const isPoint = (value: unknown): value is Point => isRecord(value) && isFiniteNumber(value.x) && isFiniteNumber(value.y);

export function isHexColor(value: unknown): value is string {
  return typeof value === 'string' && /^#[0-9a-fA-F]{6}$/.test(value);
}

export function clampStrokeWidth(width: number): number {
  if (!Number.isFinite(width)) return DEFAULT_STYLE.strokeWidth;
  return Math.min(MAX_STROKE_WIDTH, Math.max(MIN_STROKE_WIDTH, width));
}

export function clampOpacity(opacity: number): number {
  if (!Number.isFinite(opacity)) return 1;
  return Math.min(1, Math.max(0, opacity));
}

/**
 * Accepts anything and returns a valid style. `color` and `strokeWidth` fall back to
 * `fallback`; the optional fields are kept only when present and valid, so a change that
 * sets one to undefined removes it (for example "no fill"). Kind rules come later, in `styleFor`.
 */
export function sanitizeStyle(value: unknown, fallback: Style = DEFAULT_STYLE): Style {
  const record = isRecord(value) ? value : {};
  const style: Style = {
    color: isHexColor(record.color) ? record.color.toLowerCase() : fallback.color,
    strokeWidth: isFiniteNumber(record.strokeWidth) ? clampStrokeWidth(record.strokeWidth) : fallback.strokeWidth,
  };
  if (isHexColor(record.fillColor)) {
    style.fillColor = record.fillColor.toLowerCase();
    style.fillOpacity = isFiniteNumber(record.fillOpacity) ? clampOpacity(record.fillOpacity) : 1;
  }
  if (isHexColor(record.textColor)) style.textColor = record.textColor.toLowerCase();
  if (typeof record.arrowHeads === 'string' && (ARROW_HEADS as readonly string[]).includes(record.arrowHeads)) {
    style.arrowHeads = record.arrowHeads as ArrowHeads;
  }
  // The old field is left out rather than written as `fill: false`.
  if (record.fill === true) style.fill = true;
  return style;
}

/** Width of the white ring steps had before TASK-32, which grew with the font size. */
export const legacyStepRingWidth = (fontSize: number) => Math.max(1, fontSize * 0.08);

/**
 * The explicit style an annotation of `kind` is drawn with. Fields the kind does not use
 * are dropped, and styles from before TASK-32 are converted so they look the same:
 * - rectangle and ellipse: `fill: true` becomes a solid fill in the outline colour,
 * - arrow: no `arrowHeads` means a head at the end,
 * - labels without `textColor` (only old ones; new labels always have it) used `color`
 *   for everything: text drew its letters in it, callouts and steps filled their bubble
 *   with it and wrote in black or white, and steps had a thin white ring.
 * `fontSize` is the label's font size (for the old step ring).
 */
export function styleFor(kind: string, input: Style, fontSize: number = DEFAULT_FONT_SIZE): Style {
  const { color } = input;
  if (LABEL_KINDS.includes(kind) && input.textColor === undefined) {
    if (kind === 'text') return { color, strokeWidth: 0, textColor: color };
    const textColor = contrastingTextColor(color);
    if (kind === 'callout') return { color, strokeWidth: 0, fillColor: color, fillOpacity: 1, textColor };
    return { color: '#ffffff', strokeWidth: legacyStepRingWidth(fontSize), fillColor: color, fillOpacity: 1, textColor };
  }
  if (kind === 'arrow' || kind === 'line') {
    const style: Style = { color, strokeWidth: Math.max(MIN_LINE_WIDTH, input.strokeWidth) };
    if (kind === 'arrow') style.arrowHeads = input.arrowHeads ?? 'end';
    return style;
  }
  const style: Style = { color, strokeWidth: input.strokeWidth };
  if (supportsFill(kind)) {
    if (input.fillColor !== undefined) {
      style.fillColor = input.fillColor;
      style.fillOpacity = input.fillOpacity ?? 1;
    } else if (input.fill === true && FILLABLE_KINDS.includes(kind)) {
      style.fillColor = color;
      style.fillOpacity = 1;
    }
  }
  if (input.textColor !== undefined && LABEL_KINDS.includes(kind)) style.textColor = input.textColor;
  return style;
}

/** The annotation's explicit style (see `styleFor`). */
export function styleOf(annotation: Annotation): Style {
  return styleFor(annotation.kind, annotation.style, 'fontSize' in annotation ? annotation.fontSize : DEFAULT_FONT_SIZE);
}

/**
 * Black or white, whichever reads better on `background` (a `#rrggbb` colour): the text
 * colour of callouts and steps saved before TASK-32, and a good text colour for a new
 * bubble colour. Based on the colour's WCAG relative luminance (0 black, 1 white).
 */
export function contrastingTextColor(background: string): '#000000' | '#ffffff' {
  const channel = (offset: number) => {
    const value = parseInt(background.slice(offset, offset + 2), 16) / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * channel(1) + 0.7152 * channel(3) + 0.0722 * channel(5);
  // The strict WCAG crossover (about 0.18) would put black on mid reds and blues, where
  // white text is easier to read at a glance in bold; only clearly light colours
  // (yellow, light green, white, ...) get black.
  return luminance > 0.4 ? '#000000' : '#ffffff';
}

/** Makes width and height non-negative by moving the origin, e.g. after dragging up-left. */
export function normalizeBox(box: Box): Box {
  return {
    x: Math.min(box.x, box.x + box.width),
    y: Math.min(box.y, box.y + box.height),
    width: Math.abs(box.width),
    height: Math.abs(box.height),
  };
}

/** Reads a saved crop rectangle, or returns undefined if it is missing or unusable.
 * It is clamped to the image later, once the image size is known (see crop.ts). */
function parseCrop(value: unknown): Box | undefined {
  if (!isRecord(value)) return undefined;
  const { x, y, width, height } = value;
  if (![x, y, width, height].every(isFiniteNumber)) return undefined;
  const box = normalizeBox({ x: x as number, y: y as number, width: width as number, height: height as number });
  return box.width > 0 && box.height > 0 ? box : undefined;
}

/** Turns one saved annotation back into an object, or returns null if it is unusable. */
function parseAnnotation(value: unknown): Annotation | null {
  if (!isRecord(value) || typeof value.kind !== 'string') return null;
  const id = typeof value.id === 'string' && value.id !== '' ? value.id : newAnnotationId();
  const style = sanitizeStyle(value.style);
  if (BOX_KINDS.includes(value.kind)) {
    const { x, y, width, height } = value;
    if (![x, y, width, height].every(isFiniteNumber)) return null;
    const box = normalizeBox({ x: x as number, y: y as number, width: width as number, height: height as number });
    return { id, kind: value.kind as BoxKind, ...box, style: styleFor(value.kind, style) };
  }
  if (LABEL_KINDS.includes(value.kind)) return parseLabel(value, id, style);
  if (SEGMENT_KINDS.includes(value.kind)) {
    if (!isPoint(value.start) || !isPoint(value.end)) return null;
    return {
      id,
      kind: value.kind as SegmentKind,
      start: { x: value.start.x, y: value.start.y },
      end: { x: value.end.x, y: value.end.y },
      style: styleFor(value.kind, style),
    };
  }
  return null;
}

/** Reads a text, callout, or step entry. Text and callouts without visible text are
 * dropped, as the editor never saves those. */
function parseLabel(value: Record<string, unknown>, id: string, savedStyle: Style): LabelAnnotation | null {
  const { x, y } = value;
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) return null;
  const fontSize = isFiniteNumber(value.fontSize) ? clampFontSize(value.fontSize) : DEFAULT_FONT_SIZE;
  const style = styleFor(value.kind as string, savedStyle, fontSize);
  if (value.kind === 'step') return { id, kind: 'step', x, y, fontSize, style };
  if (typeof value.text !== 'string' || isBlankText(value.text)) return null;
  // Windows line endings (e.g. pasted text) become plain \n.
  const text = value.text.replace(/\r\n?/g, '\n');
  if (value.kind === 'text') return { id, kind: 'text', x, y, text, fontSize, style };
  if (!isPoint(value.tail)) return null;
  return { id, kind: 'callout', x, y, text, fontSize, tail: { x: value.tail.x, y: value.tail.y }, style };
}

export type ParseResult =
  | { ok: true; document: EditsDocument; skipped: number }
  /** The file was written by a newer version of the app. It must not be overwritten. */
  | { ok: false; reason: string };

/**
 * Reads what `load_edits` returned (the parsed edits.json, or null when the capture
 * has never been edited).
 *
 * Files without a `version` come from before TASK-9 and are read as version 1.
 * Annotations that cannot be understood are skipped and counted in `skipped`.
 */
export function parseEdits(raw: unknown): ParseResult {
  if (raw === null || raw === undefined) return { ok: true, document: emptyDocument(), skipped: 0 };
  if (!isRecord(raw)) return { ok: true, document: emptyDocument(), skipped: 0 };

  const version = raw.version === undefined ? 1 : raw.version;
  if (!isFiniteNumber(version) || version > EDITS_VERSION) {
    return {
      ok: false,
      reason: `These edits were saved by a newer version of Shotfreeze (format ${String(version)}). They are shown read-only so they are not lost.`,
    };
  }

  const list = Array.isArray(raw.annotations) ? raw.annotations : [];
  const annotations: Annotation[] = [];
  const seenIds = new Set<string>();
  for (const item of list) {
    const annotation = parseAnnotation(item);
    if (!annotation) continue;
    // Ids must be unique for selection to work; give duplicates a fresh one.
    if (seenIds.has(annotation.id)) annotation.id = newAnnotationId();
    seenIds.add(annotation.id);
    annotations.push(annotation);
  }
  const crop = parseCrop(raw.crop);
  const document: EditsDocument = crop ? { annotations, crop } : { annotations };
  return { ok: true, document, skipped: list.length - annotations.length };
}

/** Produces the edits.json contents for a document. */
export function serializeEdits(document: EditsDocument): EditsFile {
  const file: EditsFile = { version: EDITS_VERSION, annotations: structuredClone(document.annotations) };
  if (document.crop) file.crop = { ...document.crop };
  return file;
}

// ---- Document operations. Each returns a new document and leaves the input untouched,
// which is what makes undo history a simple list of snapshots. `...document` carries the
// other fields (such as the crop) over unchanged. ----

export function addAnnotation(document: EditsDocument, annotation: Annotation): EditsDocument {
  return { ...document, annotations: [...document.annotations, annotation] };
}

export function replaceAnnotation(document: EditsDocument, annotation: Annotation): EditsDocument {
  return {
    ...document,
    annotations: document.annotations.map((existing) => (existing.id === annotation.id ? annotation : existing)),
  };
}

export function removeAnnotation(document: EditsDocument, id: string): EditsDocument {
  return { ...document, annotations: document.annotations.filter((annotation) => annotation.id !== id) };
}

export function findAnnotation(document: EditsDocument, id: string | null): Annotation | undefined {
  return id === null ? undefined : document.annotations.find((annotation) => annotation.id === id);
}

/**
 * The annotation with some style fields changed, in the explicit form (`styleFor`).
 * Setting an optional field to undefined removes it, e.g. `{ fillColor: undefined }` for no fill.
 */
export function restyleAnnotation(annotation: Annotation, change: Partial<Style>): Annotation {
  const merged = sanitizeStyle({ ...styleOf(annotation), ...change }, annotation.style);
  const fontSize = 'fontSize' in annotation ? annotation.fontSize : DEFAULT_FONT_SIZE;
  return { ...annotation, style: styleFor(annotation.kind, merged, fontSize) } as Annotation;
}

const STYLE_FIELDS = ['color', 'strokeWidth', 'fillColor', 'fillOpacity', 'textColor', 'arrowHeads', 'fill'] as const;

export function sameStyle(a: Style, b: Style): boolean {
  return STYLE_FIELDS.every((field) => a[field] === b[field]);
}

/** The document with a new crop, or with no crop when `crop` is undefined. The annotations
 * are shared, not changed: they keep their original-image coordinates. */
export function setCrop(document: EditsDocument, crop: Box | undefined): EditsDocument {
  const { crop: _previous, ...rest } = document;
  return crop ? { ...rest, crop: { ...crop } } : rest;
}
