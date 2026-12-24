// The editor window's shared state, in one place.
//
// Every editor module reads `state`. Each field lists which modules change it, so a
// change can be traced without searching the whole editor. Nothing here touches the page;
// the page elements live in dom.ts.
import { effectiveCrop, fullImageBox } from './crop.ts';
import type { BoxHandle, Handle } from './geometry.ts';
import { type History, createHistory } from './history.ts';
import * as labelTools from './label-tools.ts';
import { type Annotation, type Box, DEFAULT_STYLE, type EditsDocument, type Point, type Style, emptyDocument, sameDocument, styleFor } from './model.ts';
import type { QuickStyle } from './quick-styles.ts';
import { annotationsWithIds } from './selection.ts';
import type { Size, Viewport } from './viewport.ts';

/** Size of the selection handles, in CSS pixels. */
export const HANDLE_SIZE = 8;
/** Extra reach around thin shapes when clicking, in CSS pixels. */
export const CLICK_TOLERANCE = 4;
/** Drags shorter than this (in CSS pixels) draw nothing: they were meant as clicks. */
export const MINIMUM_DRAW_SIZE = 4;

export type Tool = 'select' | 'rectangle' | 'ellipse' | 'arrow' | 'line' | 'highlight' | 'blur' | 'pixelate' | labelTools.LabelTool | 'crop';
/** Tools that draw a new shape annotation by dragging. */
export type DrawingTool = Exclude<Tool, 'select' | 'crop' | labelTools.LabelTool>;

/** What the pointer is doing while a button is held down. Resizing and drawing remember
 * the last pointer position, so pressing or releasing Shift mid-drag can redo the shape. */
export type Gesture =
  | { kind: 'pan'; last: Point }
  /** Moves the selected annotations (`ids`). `ifClicked` is the selection to make when the
   * button is released without dragging, for presses whose meaning depends on that. */
  | { kind: 'move'; ids: readonly string[]; start: Point; ifClicked?: readonly string[]; dragged: boolean }
  /** Draws a rectangle that selects what it touches, on top of the selection `before`. */
  | { kind: 'marquee'; start: Point; end: Point; before: readonly string[] }
  | { kind: 'resize'; original: Annotation; handle: Handle; start: Point; last?: Point }
  | { kind: 'draw'; template: Annotation; start: Point; last?: Point }
  /** Text, callout, or step tool: acts when the button is released (see label-tools.ts). */
  | { kind: 'place'; template: labelTools.LabelTemplate; start: Point; dragged: boolean }
  // Crop tool gestures. `original` is the crop rectangle when the drag began, restored
  // if the drag is cancelled.
  | { kind: 'crop-resize'; original: Box; handle: BoxHandle }
  | { kind: 'crop-move'; original: Box; start: Point }
  | { kind: 'crop-draw'; original: Box; start: Point };

interface EditorState {
  /** The capture being edited. Set by lifecycle.ts. */
  captureId: string;
  /** The untouched original, once loaded, and its size. Set by lifecycle.ts. */
  image: HTMLImageElement | null;
  imageSize: Size;
  /** Committed documents for undo and redo. Changed by edits.ts (and set on load). */
  history: History<EditsDocument>;
  /** The document as it was when the window opened, to tell whether anything was changed
   * since. Set by lifecycle.ts. */
  opened: EditsDocument;
  /** An edit in progress (dragging, picking a colour). Shown, but not yet an undo step.
   * Set by pointer.ts and toolbar.ts while editing; cleared by edits.ts on commit. */
  draft: EditsDocument | null;
  /** The ids of the selected annotations, in the order they were selected. Changed by
   * edits.ts (`select`) and text-editing.ts. */
  selectedIds: readonly string[];
  /** The active tool. Changed by toolbar.ts (`setTool`). */
  tool: Tool;
  /**
   * The crop rectangle being adjusted while the Crop tool is active (image pixels), or null
   * otherwise. It becomes an edit (one undo step) only when the crop is applied: by
   * pressing Enter, double-clicking, or switching to another tool. Esc throws it away.
   * Changed by toolbar.ts and pointer.ts.
   */
  cropEdit: Box | null;
  /** The one style all tools shared before TASK-34 (settings.json `editorStyle`): the
   * starting style of every tool that has no style of its own yet. Set on load. */
  defaultStyle: Style;
  /** Each tool's style for the next annotation it draws, by annotation kind, in the
   * explicit form (`styleFor`). Loaded from settings.json `toolStyles` by lifecycle.ts,
   * changed and saved by inspector.ts; read through `toolStyle`. */
  toolStyles: Record<string, Style>;
  /** The user's saved quick styles (settings.json). Changed by inspector.ts. */
  quickStyles: QuickStyle[];
  /** Font size for new text, callouts, and steps, in image pixels. Changed by inspector.ts. */
  defaultFontSize: number;
  /** Zoom and pan. Changed by view.ts. */
  viewport: Viewport;
  /** While true, the view refits whenever the window changes size. Zooming or panning
   * ends it. Changed by view.ts. */
  fitMode: boolean;
  /** The pointer gesture in progress. Changed by pointer.ts. */
  gesture: (Gesture & { pointerId: number }) | null;
  /** Space is held: dragging pans. Changed by keyboard.ts. */
  spaceHeld: boolean;
  /** Set when the edits cannot be safely edited and saved (e.g. written by a newer
   * version). Set by lifecycle.ts. */
  readOnly: boolean;
  /** The text box or callout being typed into, shown in place of its saved version.
   * Changed by text-editing.ts. */
  textEdit: labelTools.TextEdit | null;
}

const untouched = emptyDocument();

export const state: EditorState = {
  captureId: '',
  image: null,
  imageSize: { width: 1, height: 1 },
  history: createHistory(untouched),
  opened: untouched,
  draft: null,
  selectedIds: [],
  tool: 'select',
  cropEdit: null,
  defaultStyle: DEFAULT_STYLE,
  toolStyles: {},
  quickStyles: [],
  defaultFontSize: labelTools.loadDefaultFontSize(),
  viewport: { scale: 1, offsetX: 0, offsetY: 0 },
  fitMode: true,
  gesture: null,
  spaceHeld: false,
  readOnly: false,
  textEdit: null,
};

/** The document as shown: the draft or the latest committed one, with the text being typed. */
export const currentDocument = () => labelTools.withTextEdit(state.draft ?? state.history.present, state.textEdit);
/** Whether the image differs from when the window opened. Undoing everything counts as unchanged. */
export const isChanged = () => !sameDocument(currentDocument(), state.opened);
/** The style the tool drawing `kind` gives its next annotation. */
export const toolStyle = (kind: string): Style => state.toolStyles[kind] ?? styleFor(kind, state.defaultStyle);
/** The selected annotations as shown, in the order they were selected. */
export const selectedAnnotations = () => annotationsWithIds(currentDocument(), state.selectedIds);
/** The selected annotation when it is the only one. Only then are there handles to resize it. */
export const onlySelectedAnnotation = () => (state.selectedIds.length === 1 ? selectedAnnotations()[0] : undefined);
export const pixelRatio = () => window.devicePixelRatio || 1;
/** The applied crop, or the whole image when there is none. */
export const appliedCrop = () => effectiveCrop(state.imageSize, currentDocument().crop);
/** What Fit and 100% centre on: the whole image while cropping (so the crop can grow),
 * otherwise the cropped area. */
export const focusRegion = () => (state.tool === 'crop' ? fullImageBox(state.imageSize) : appliedCrop());
