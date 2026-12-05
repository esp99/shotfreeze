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

export interface Style {
  /** CSS colour as `#rrggbb`. */
  color: string;
  /** Stroke width in image pixels. */
  strokeWidth: number;
  /**
   * Whether a closed shape (rectangle, ellipse) is filled solid with `color`, under its
   * outline. One colour for both keeps the toolbar simple; a see-through fill is what the
   * highlight tool is for. Only stored when true, so styles and edits.json files from
   * before fill existed are unchanged, and kinds that cannot be filled ignore it.
   */
  fill?: boolean;
}

export const DEFAULT_STYLE: Style = { color: '#e5484d', strokeWidth: 4 };
export const MIN_STROKE_WIDTH = 1;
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
/** Closed outline shapes, which can be filled (see `Style.fill`). */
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

export function supportsFill(kind: string): boolean {
  return FILLABLE_KINDS.includes(kind);
}

/** Whether the annotation is drawn filled: its style asks for it and its kind allows it. */
export function isFilled(annotation: Annotation): boolean {
  return annotation.style.fill === true && supportsFill(annotation.kind);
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

/** Accepts anything and returns a valid style, falling back to `fallback` field by field. */
export function sanitizeStyle(value: unknown, fallback: Style = DEFAULT_STYLE): Style {
  const record = isRecord(value) ? value : {};
  const style: Style = {
    color: isHexColor(record.color) ? record.color.toLowerCase() : fallback.color,
    strokeWidth: isFiniteNumber(record.strokeWidth) ? clampStrokeWidth(record.strokeWidth) : fallback.strokeWidth,
  };
  const fill = typeof record.fill === 'boolean' ? record.fill : fallback.fill === true;
  // Leave the field out rather than writing `fill: false` (see `Style.fill`).
  if (fill) style.fill = true;
  return style;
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
    return { id, kind: value.kind as BoxKind, ...box, style };
  }
  if (LABEL_KINDS.includes(value.kind)) return parseLabel(value, id, style);
  if (SEGMENT_KINDS.includes(value.kind)) {
    if (!isPoint(value.start) || !isPoint(value.end)) return null;
    return {
      id,
      kind: value.kind as SegmentKind,
      start: { x: value.start.x, y: value.start.y },
      end: { x: value.end.x, y: value.end.y },
      style,
    };
  }
  return null;
}

/** Reads a text, callout, or step entry. Text and callouts without visible text are
 * dropped, as the editor never saves those. */
function parseLabel(value: Record<string, unknown>, id: string, style: Style): LabelAnnotation | null {
  const { x, y } = value;
  if (!isFiniteNumber(x) || !isFiniteNumber(y)) return null;
  const fontSize = isFiniteNumber(value.fontSize) ? clampFontSize(value.fontSize) : DEFAULT_FONT_SIZE;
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
      reason: `These edits were saved by a newer version of Snapshot Manager (format ${String(version)}). They are shown read-only so they are not lost.`,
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

export function restyleAnnotation(annotation: Annotation, style: Partial<Style>): Annotation {
  return { ...annotation, style: sanitizeStyle({ ...annotation.style, ...style }, annotation.style) };
}

export function sameStyle(a: Style, b: Style): boolean {
  return a.color === b.color && a.strokeWidth === b.strokeWidth && (a.fill === true) === (b.fill === true);
}

/** The document with a new crop, or with no crop when `crop` is undefined. The annotations
 * are shared, not changed: they keep their original-image coordinates. */
export function setCrop(document: EditsDocument, crop: Box | undefined): EditsDocument {
  const { crop: _previous, ...rest } = document;
  return crop ? { ...rest, crop: { ...crop } } : rest;
}
