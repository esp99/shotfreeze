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
}

export const DEFAULT_STYLE: Style = { color: '#e5484d', strokeWidth: 4 };
export const MIN_STROKE_WIDTH = 1;
export const MAX_STROKE_WIDTH = 64;

/**
 * Annotations come in two geometric families, so later tools can reuse the same
 * selection, move, and resize behaviour:
 * - box annotations are defined by a rectangle (rectangle now; ellipse, blur,
 *   pixelate, highlight, text, and callouts later),
 * - segment annotations by two end points (arrow now; line later).
 */
export type BoxKind = 'rectangle' | RedactionKind | 'highlight';
/** Box kinds that hide what is under them (TASK-13). See `drawingOrder` for how they layer. */
export type RedactionKind = 'blur' | 'pixelate';
export type SegmentKind = 'arrow';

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

export type Annotation = BoxAnnotation | SegmentAnnotation;

/** The edits of one capture, as kept in memory and in undo history. */
export interface EditsDocument {
  annotations: Annotation[];
}

/** What edits.json contains. */
export interface EditsFile {
  version: number;
  annotations: Annotation[];
}

const REDACTION_KINDS: readonly string[] = ['blur', 'pixelate'];
const BOX_KINDS: readonly string[] = ['rectangle', ...REDACTION_KINDS, 'highlight'];
/** Box kinds that cover their whole area, so a click anywhere inside selects them. */
const FILLED_BOX_KINDS: readonly string[] = [...REDACTION_KINDS, 'highlight'];
const SEGMENT_KINDS: readonly string[] = ['arrow'];

export function isBoxAnnotation(annotation: Annotation): annotation is BoxAnnotation {
  return BOX_KINDS.includes(annotation.kind);
}

/** Blur and pixelate: annotations that hide the original pixels under their box. */
export function isRedaction(annotation: Annotation): annotation is BoxAnnotation & { kind: RedactionKind } {
  return REDACTION_KINDS.includes(annotation.kind);
}

/** Whether the annotation covers its whole box (hit on the inside, not just the outline). */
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
  return {
    color: isHexColor(record.color) ? record.color.toLowerCase() : fallback.color,
    strokeWidth: isFiniteNumber(record.strokeWidth) ? clampStrokeWidth(record.strokeWidth) : fallback.strokeWidth,
  };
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
  return { ok: true, document: { annotations }, skipped: list.length - annotations.length };
}

/** Produces the edits.json contents for a document. */
export function serializeEdits(document: EditsDocument): EditsFile {
  return { version: EDITS_VERSION, annotations: structuredClone(document.annotations) };
}

// ---- Document operations. Each returns a new document and leaves the input untouched,
// which is what makes undo history a simple list of snapshots. ----

export function addAnnotation(document: EditsDocument, annotation: Annotation): EditsDocument {
  return { annotations: [...document.annotations, annotation] };
}

export function replaceAnnotation(document: EditsDocument, annotation: Annotation): EditsDocument {
  return {
    annotations: document.annotations.map((existing) => (existing.id === annotation.id ? annotation : existing)),
  };
}

export function removeAnnotation(document: EditsDocument, id: string): EditsDocument {
  return { annotations: document.annotations.filter((annotation) => annotation.id !== id) };
}

export function findAnnotation(document: EditsDocument, id: string | null): Annotation | undefined {
  return id === null ? undefined : document.annotations.find((annotation) => annotation.id === id);
}

export function restyleAnnotation(annotation: Annotation, style: Partial<Style>): Annotation {
  return { ...annotation, style: sanitizeStyle({ ...annotation.style, ...style }, annotation.style) };
}

export function sameStyle(a: Style, b: Style): boolean {
  return a.color === b.color && a.strokeWidth === b.strokeWidth;
}
