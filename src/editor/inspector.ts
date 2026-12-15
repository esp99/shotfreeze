// The inspector panel on the right (TASK-33): the style of the selected annotations or,
// with nothing selected, of the active tool for the next annotation it draws.
//
// With several annotations selected (TASK-25) it shows every section that applies to at
// least one of them, and a value only where they agree. A change goes to each annotation
// it means something for (see `restyleInGroup` in selection.ts), as one undo step.
//
// The panel's controls are written once in editor.html; `updateInspector` only shows the
// sections that apply and sets their values. Rebuilding them on every update would break
// a slider while it is being dragged, as the editor updates its controls after each edit.
//
// A change to the selected annotation is previewed while a slider moves or the colour
// picker is open (a draft, see state.ts) and becomes one undo step when it is let go
// (`final`). Every change also becomes the style of that kind's tool, so the next
// annotation looks like the last one styled.
import { invoke } from '@tauri-apps/api/core';
import { showError, ui } from './dom.ts';
import { commitEdit, deleteSelected } from './edits.ts';
import * as labelTools from './label-tools.ts';
import {
  type Annotation,
  type ArrowHeads,
  type Style,
  contrastingTextColor,
  isLabelAnnotation,
  isRedaction,
  sameStyle,
  styleFor,
  styleOf,
  supportsFill,
  supportsTextColor,
} from './model.ts';
import { selectedAnnotations, state, toolStyle } from './state.ts';
import { drawAnnotations } from './render.ts';
import {
  BUILT_IN_QUICK_STYLES,
  PREVIEW_HEIGHT,
  PREVIEW_WIDTH,
  type QuickStyle,
  addQuickStyle,
  applyQuickStyle,
  previewAnnotation,
  removeQuickStyle,
} from './quick-styles.ts';
import { type StyleChange, annotationsWithIds, changeAnnotations, commonValue, resolveStyleChange, restyleInGroup } from './selection.ts';
import { requestRender } from './view.ts';

/** The colours offered as swatches; the colour picker after them allows any other. */
export const PALETTE = ['#e5484d', '#f76b15', '#ffc53d', '#30a46c', '#0090ff', '#8e4ec6', '#1c2024', '#ffffff'] as const;

const KIND_NAMES: Record<string, string> = {
  rectangle: 'Rectangle',
  ellipse: 'Ellipse',
  arrow: 'Arrow',
  line: 'Line',
  highlight: 'Highlight',
  blur: 'Blur',
  pixelate: 'Pixelate',
  text: 'Text',
  callout: 'Callout',
  step: 'Step',
  crop: 'Crop',
};

/** One look shown in the inspector: that of a selected annotation, or the active tool's. */
interface Look {
  kind: string;
  style: Style;
}

/** The looks the inspector shows: of every selected annotation, or of the active tool
 * for new ones, or none at all. */
function inspectorLooks(): Look[] {
  const selected = selectedAnnotations();
  if (selected.length > 0) return selected.map((annotation) => ({ kind: annotation.kind, style: styleOf(annotation) }));
  if (state.tool === 'select' || state.tool === 'crop') return [];
  return [{ kind: state.tool, style: toolStyle(state.tool) }];
}

const isLineKind = (kind: string) => kind === 'arrow' || kind === 'line';
const isRedactionKind = (kind: string) => kind === 'blur' || kind === 'pixelate';

/** Whether something is selected that can be restyled. A new label still being typed is
 * selected but not in the document yet; a change then goes to its tool. */
const hasCommittedSelection = () => annotationsWithIds(state.history.present, state.selectedIds).length > 0;

/** Outline width used when an outline is switched back on from "none". */
const outlineWidthAfterNone = (kind: string) => (supportsTextColor(kind) ? 2 : 4);

// ---- Applying changes ----

/**
 * Applies a style change to the selected annotations (previewed, or one undo step when
 * `final`) or, with nothing selected, to the active tool's style.
 */
function changeStyle(change: StyleChange, final: boolean) {
  if (state.readOnly) return;
  if (hasCommittedSelection()) {
    changeSelected((annotation) => restyleInGroup(annotation, change), final);
    return;
  }
  const [target] = inspectorLooks();
  if (!target) return;
  const style = styleFor(target.kind, { ...target.style, ...resolveStyleChange(change, target.kind, target.style) });
  state.toolStyles[target.kind] = style;
  if (final) rememberToolStyle(target.kind, style);
  updateInspector();
}

/**
 * Restyles every selected annotation with `restyle`, which returns an annotation it does
 * not apply to unchanged. The others' looks become those of their tools; when two of a
 * kind end up different, the one selected last wins.
 */
function changeSelected(restyle: (annotation: Annotation) => Annotation, final: boolean) {
  const before = state.history.present;
  const next = changeAnnotations(before, state.selectedIds, restyle);
  if (!final) {
    state.draft = next;
    requestRender();
    updateInspector();
    return;
  }
  commitEdit(next);
  const changed = annotationsWithIds(next, state.selectedIds).filter((annotation) => !before.annotations.includes(annotation));
  const styles = new Map(changed.map((annotation) => [annotation.kind, styleOf(annotation)]));
  for (const [kind, style] of styles) rememberToolStyle(kind, style);
  // A committed change refreshes the panel itself, but re-picking the same look does not.
  updateInspector();
}

/** Makes `style` the style of the tool that draws `kind`, and saves it in settings.json. */
export function rememberToolStyle(kind: string, style: Style) {
  state.toolStyles[kind] = style;
  const saved = lastSaved.get(kind);
  if (saved && sameStyle(saved, style)) return;
  lastSaved.set(kind, style);
  invoke<Style>('set_tool_style', { tool: kind, style }).catch(showError);
}

/** The style last sent to settings.json per tool in this window, to skip saving repeats.
 * (state.toolStyles also changes while a slider previews, so it cannot tell.) */
const lastSaved = new Map<string, Style>();

function pickOutline(color: string | null, final: boolean) {
  if (color === null) changeStyle({ strokeWidth: 0 }, final);
  else {
    // Picking a colour brings back an outline that was switched off.
    changeStyle((kind, style) => (style.strokeWidth === 0 ? { color, strokeWidth: outlineWidthAfterNone(kind) } : { color }), final);
  }
}

function setFill(on: boolean) {
  if (!on) {
    changeStyle((kind) => (supportsFill(kind) ? { fillColor: undefined, fillOpacity: undefined } : {}), true);
    return;
  }
  // Labels start with a solid fill that their text reads well on; shapes start with a
  // soft fill in their outline colour, so the shape stays see-through, which is the
  // usual reason to fill one.
  changeStyle((kind, style) => {
    // In a group, those that have a fill already keep it, and lines have none.
    if (!supportsFill(kind) || style.fillColor !== undefined) return {};
    const remembered = state.toolStyles[kind];
    const labelFill = contrastingTextColor(style.textColor ?? style.color);
    return {
      fillColor: remembered?.fillColor ?? (supportsTextColor(kind) ? labelFill : style.color),
      fillOpacity: remembered?.fillOpacity ?? defaultFillOpacity(kind),
    };
  }, true);
}

/** Labels get a solid fill, so their text stays readable; shapes a see-through one. */
const defaultFillOpacity = (kind: string) => (supportsTextColor(kind) ? 1 : 0.25);

/** Applies a font size to new labels (remembered) and to the selected labels. */
function changeFontSize(size: number) {
  if (state.readOnly) return;
  state.defaultFontSize = labelTools.saveDefaultFontSize(size);
  const fontSize = state.defaultFontSize;
  commitEdit(
    changeAnnotations(state.history.present, state.selectedIds, (annotation) =>
      isLabelAnnotation(annotation) ? { ...annotation, fontSize } : annotation,
    ),
  );
  updateInspector();
}

// ---- Showing the target ----

/** Marks the swatch of `color` (or the "none" swatch for null) as the current one.
 * Undefined, when the selected annotations differ, marks none of them. */
function showSwatch(row: HTMLElement, color: string | null | undefined) {
  for (const swatch of row.querySelectorAll<HTMLButtonElement>('.swatch')) {
    const value = swatch.dataset.color ?? null;
    swatch.classList.toggle('current', value === color);
    swatch.setAttribute('aria-pressed', String(value === color));
  }
  const picker = row.querySelector<HTMLInputElement>('input[type=color]');
  if (picker && color && document.activeElement !== picker) picker.value = color;
}

/** Shows the value all selected annotations share. When they differ, the slider sits at
 * the value of the one selected last. */
function showRange(input: HTMLInputElement, output: HTMLOutputElement, values: number[], unit: string) {
  if (values.length === 0) return;
  // Leave a slider alone while it is being dragged.
  if (document.activeElement !== input) input.value = String(values[values.length - 1]);
  const value = commonValue(values);
  output.textContent = value === undefined ? 'Mixed' : `${Math.round(value * 10) / 10}${unit}`;
}

/** Shows the sections that apply to the selection or the active tool, with their values. */
export function updateInspector() {
  const looks = inspectorLooks();
  const { inspector: panel } = ui;
  const count = state.selectedIds.length;
  panel.fields.disabled = state.readOnly;
  // The kind all looks share; a mixed group has none.
  const kind = looks.length > 0 ? (commonValue(looks.map((look) => look.kind)) ?? '') : state.tool === 'crop' ? 'crop' : '';
  const name = KIND_NAMES[kind] ?? '';

  panel.title.textContent = count > 1 ? `${count} annotations` : name || 'Nothing selected';
  panel.icon.setAttribute('href', `#icon-${kind || 'select'}`);
  panel.hint.textContent =
    looks.length === 0
      ? kind === 'crop'
        ? 'Drag the handles, move the area, or draw a new one. Enter or a double-click applies it; Esc cancels.'
        : 'Select an annotation to change its look, or pick a tool to set the look of the next one.'
      : count > 1
        ? 'Changes apply to all of them, where they fit, and to new ones.'
        : count === 1
          ? `Changes apply to this ${name.toLowerCase()} and to new ones.`
          : `The look of the next ${name.toLowerCase()} you add.`;

  const outlined = looks.filter((look) => !isRedactionKind(look.kind));
  const fillable = looks.filter((look) => supportsFill(look.kind));
  const labels = looks.filter((look) => supportsTextColor(look.kind));
  const arrows = looks.filter((look) => look.kind === 'arrow');
  panel.quickSection.hidden = outlined.length === 0;
  panel.textSection.hidden = labels.length === 0;
  panel.outlineSection.hidden = outlined.length === 0;
  panel.fillSection.hidden = fillable.length === 0;
  panel.headsSection.hidden = arrows.length === 0;
  panel.redactionSection.hidden = looks.length === 0 || outlined.length > 0;
  panel.cropSection.hidden = kind !== 'crop';
  panel.arrangeSection.hidden = count === 0;
  // There is no single look to save when several annotations are selected.
  panel.saveQuickStyleButton.hidden = count > 1;

  if (outlined.length > 0) {
    showQuickStyles(outlined[outlined.length - 1].kind);
    const highlightsOnly = outlined.every((look) => look.kind === 'highlight');
    const anyLine = outlined.some((look) => isLineKind(look.kind));
    panel.outlineTitle.textContent = highlightsOnly
      ? 'Colour'
      : outlined.every((look) => isLineKind(look.kind))
        ? 'Line'
        : 'Outline';
    // Only closed shapes and labels can do without an outline.
    panel.outlineNone.hidden = fillable.length === 0;
    showSwatch(
      panel.outlineSwatches,
      commonValue(outlined.map(({ kind, style }) => (style.strokeWidth === 0 && supportsFill(kind) ? null : style.color))),
    );
    panel.widthRow.hidden = highlightsOnly;
    panel.widthInput.min = anyLine ? '1' : '0';
    const widths = outlined.filter((look) => look.kind !== 'highlight').map((look) => look.style.strokeWidth);
    showRange(panel.widthInput, panel.widthOutput, widths, ' px');
  }

  if (labels.length > 0) {
    showSwatch(panel.textSwatches, commonValue(labels.map(({ style }) => style.textColor ?? style.color)));
    const sizes = selectedAnnotations().flatMap((annotation) => ('fontSize' in annotation ? [annotation.fontSize] : []));
    const size = sizes.length > 0 ? commonValue(sizes) : state.defaultFontSize;
    if (size === undefined) ui.fontSizeSelect.selectedIndex = -1; // different sizes: show none
    else labelTools.showFontSize(ui.fontSizeSelect, size);
  }

  if (fillable.length > 0) {
    const filled = fillable.filter((look) => look.style.fillColor !== undefined);
    panel.fillSwitch.checked = filled.length === fillable.length;
    // Some filled, some not: the switch sits in between, and clicking it fills the rest.
    panel.fillSwitch.indeterminate = filled.length > 0 && filled.length < fillable.length;
    panel.fillBody.classList.toggle('off', filled.length === 0);
    showSwatch(panel.fillSwatches, commonValue(fillable.map(({ style }) => style.fillColor ?? null)));
    const opacities = (filled.length > 0 ? filled : fillable).map(({ style }) => Math.round((style.fillOpacity ?? 1) * 100));
    showRange(panel.opacityInput, panel.opacityOutput, opacities, ' %');
  }

  if (arrows.length > 0) {
    const heads = commonValue(arrows.map(({ style }) => style.arrowHeads ?? 'end'));
    for (const button of panel.headButtons) button.setAttribute('aria-pressed', String(button.dataset.heads === heads));
  }
}

// ---- Quick styles (TASK-34) ----

/** The style previews are drawn from, so they show each look the same way whatever is selected. */
const PREVIEW_BASE: Style = { color: '#1c2024', strokeWidth: 4, textColor: '#1c2024', arrowHeads: 'end' };

/** What the quick styles currently show (kind and saved list), to redraw them only when it changes. */
let shownQuickStyles = '';

/** Shows the built-in and saved quick styles as previews of `kind`. */
function showQuickStyles(kind: string) {
  const key = `${kind}|${JSON.stringify(state.quickStyles)}`;
  if (key === shownQuickStyles) return;
  shownQuickStyles = key;
  const items = [
    ...BUILT_IN_QUICK_STYLES.map((quick) => ({ quick, savedIndex: -1 })),
    ...state.quickStyles.map((quick, savedIndex) => ({ quick, savedIndex })),
  ];
  ui.inspector.quickStyles.replaceChildren(...items.map(({ quick, savedIndex }) => quickStyleItem(kind, quick, savedIndex)));
}

function quickStyleItem(kind: string, quick: QuickStyle, savedIndex: number): HTMLElement {
  const item = document.createElement('div');
  item.className = 'quick-style';
  const apply = document.createElement('button');
  apply.type = 'button';
  apply.className = 'apply';
  apply.title = quick.name;
  apply.append(previewCanvas(kind, quick.style));
  apply.addEventListener('click', () => {
    applyQuick(quick.style);
    apply.blur(); // give the keyboard shortcuts back to the canvas
  });
  item.append(apply);
  if (savedIndex >= 0) {
    const remove = document.createElement('button');
    remove.type = 'button';
    remove.className = 'remove';
    remove.textContent = '×';
    remove.title = `Remove ${quick.name}`;
    remove.addEventListener('click', () => {
      state.quickStyles = removeQuickStyle(state.quickStyles, savedIndex);
      saveQuickStyles();
    });
    item.append(remove);
  }
  return item;
}

/** A small picture of an annotation of `kind` in the quick style's look, drawn by render.ts
 * exactly as the canvas would draw it. */
function previewCanvas(kind: string, quickStyle: Style): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = PREVIEW_WIDTH;
  canvas.height = PREVIEW_HEIGHT;
  const context = canvas.getContext('2d');
  if (context) {
    context.fillStyle = '#eef0f3';
    context.fillRect(0, 0, PREVIEW_WIDTH, PREVIEW_HEIGHT);
    drawAnnotations(context, [previewAnnotation(kind, applyQuickStyle(kind, PREVIEW_BASE, quickStyle))]);
  }
  return canvas;
}

/** Applies a quick style to the selected annotations (one undo step) or to the active tool. */
function applyQuick(quickStyle: Style) {
  if (state.readOnly) return;
  if (hasCommittedSelection()) {
    changeSelected(
      (annotation) =>
        // Blur and pixelate have no look.
        isRedaction(annotation)
          ? annotation
          : { ...annotation, style: applyQuickStyle(annotation.kind, styleOf(annotation), quickStyle) },
      true,
    );
    return;
  }
  const [target] = inspectorLooks();
  if (!target) return;
  rememberToolStyle(target.kind, applyQuickStyle(target.kind, target.style, quickStyle));
  updateInspector();
}

function saveCurrentAsQuickStyle() {
  const [target] = inspectorLooks();
  if (!target || state.selectedIds.length > 1 || state.readOnly) return;
  state.quickStyles = addQuickStyle(state.quickStyles, target.style);
  saveQuickStyles();
}

function saveQuickStyles() {
  invoke<QuickStyle[]>('set_quick_styles', { quickStyles: state.quickStyles }).catch(showError);
  updateInspector();
}

// ---- Wiring ----

/** Fills a swatch row: an optional "none" swatch, the palette, and a colour picker. */
function buildSwatches(row: HTMLElement, label: string, onPick: (color: string | null, final: boolean) => void) {
  for (const color of PALETTE) {
    const swatch = document.createElement('button');
    swatch.type = 'button';
    swatch.className = 'swatch';
    swatch.dataset.color = color;
    swatch.style.background = color;
    swatch.title = `${label}: ${color}`;
    row.append(swatch);
  }
  const picker = document.createElement('input');
  picker.type = 'color';
  picker.title = `${label}: other colour`;
  row.append(picker);
  row.addEventListener('click', (event) => {
    const swatch = (event.target as HTMLElement).closest<HTMLButtonElement>('.swatch');
    if (!swatch) return;
    onPick(swatch.dataset.color ?? null, true);
    swatch.blur(); // give the keyboard shortcuts back to the canvas
  });
  // `input` fires while the colour picker is open (preview); `change` when a colour is chosen.
  picker.addEventListener('input', () => onPick(picker.value, false));
  picker.addEventListener('change', () => {
    onPick(picker.value, true);
    picker.blur();
  });
}

/** A slider previews while dragged and commits once when let go. */
function wireRange(input: HTMLInputElement, toChange: (value: number) => StyleChange) {
  input.addEventListener('input', () => changeStyle(toChange(Number(input.value)), false));
  input.addEventListener('change', () => {
    changeStyle(toChange(Number(input.value)), true);
    input.blur();
  });
}

export function installInspector() {
  const { inspector: panel } = ui;
  buildSwatches(panel.outlineSwatches, 'Outline', pickOutline);
  buildSwatches(panel.fillSwatches, 'Fill', (fillColor, final) => {
    if (fillColor === null) return;
    // Picking a colour switches the fill on.
    changeStyle(
      (kind, style) => (supportsFill(kind) ? { fillColor, fillOpacity: style.fillOpacity ?? defaultFillOpacity(kind) } : {}),
      final,
    );
  });
  buildSwatches(panel.textSwatches, 'Text', (textColor, final) => {
    if (textColor !== null) changeStyle((kind) => (supportsTextColor(kind) ? { textColor } : {}), final);
  });
  wireRange(panel.widthInput, (strokeWidth) => ({ strokeWidth }));
  wireRange(panel.opacityInput, (percent) => (_kind, style) => (style.fillColor === undefined ? {} : { fillOpacity: percent / 100 }));
  panel.fillSwitch.addEventListener('change', () => {
    setFill(panel.fillSwitch.checked);
    panel.fillSwitch.blur();
  });
  for (const button of panel.headButtons) {
    button.addEventListener('click', () => {
      changeStyle((kind) => (kind === 'arrow' ? { arrowHeads: button.dataset.heads as ArrowHeads } : {}), true);
      button.blur();
    });
  }
  ui.fontSizeSelect.addEventListener('change', () => {
    changeFontSize(Number(ui.fontSizeSelect.value));
    ui.fontSizeSelect.blur();
  });
  panel.deleteButton.addEventListener('click', deleteSelected);
  panel.saveQuickStyleButton.addEventListener('click', () => {
    saveCurrentAsQuickStyle();
    panel.saveQuickStyleButton.blur();
  });
  installCollapse();
}

// ---- Showing and hiding the panel ----

const HIDDEN_KEY = 'editor.inspectorHidden';

/** The panel can be hidden to give a narrow window's canvas more room; the choice is remembered. */
function installCollapse() {
  const toggle = ui.inspector.toggleButton;
  const apply = (hidden: boolean) => {
    document.body.classList.toggle('inspector-hidden', hidden);
    toggle.setAttribute('aria-pressed', String(!hidden));
    toggle.title = hidden ? 'Show the style panel' : 'Hide the style panel';
  };
  let hidden = false;
  try {
    hidden = localStorage.getItem(HIDDEN_KEY) === '1';
  } catch {
    // Storage unavailable: the panel starts shown.
  }
  apply(hidden);
  toggle.addEventListener('click', () => {
    hidden = !hidden;
    apply(hidden);
    try {
      localStorage.setItem(HIDDEN_KEY, hidden ? '1' : '0');
    } catch {
      // Not remembered; it still applies to this window.
    }
    toggle.blur();
  });
}

