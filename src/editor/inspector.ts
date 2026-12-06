// The inspector panel on the right (TASK-33): the style of the selected annotation or,
// with nothing selected, of the active tool for the next annotation it draws.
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
  type ArrowHeads,
  type Style,
  contrastingTextColor,
  findAnnotation,
  isLabelAnnotation,
  replaceAnnotation,
  restyleAnnotation,
  sameStyle,
  styleFor,
  styleOf,
  supportsFill,
  supportsTextColor,
} from './model.ts';
import { selectedAnnotation, state, toolStyle } from './state.ts';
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

/** What the inspector shows: a selected annotation, the active tool, or nothing. */
interface Target {
  kind: string;
  style: Style;
  /** True for a selected annotation, false for the tool's style for new ones. */
  selected: boolean;
}

function inspectorTarget(): Target | null {
  const annotation = selectedAnnotation();
  if (annotation) return { kind: annotation.kind, style: styleOf(annotation), selected: true };
  if (state.tool === 'select' || state.tool === 'crop') return null;
  return { kind: state.tool, style: toolStyle(state.tool), selected: false };
}

/** Outline width used when an outline is switched back on from "none". */
const outlineWidthAfterNone = (kind: string) => (supportsTextColor(kind) ? 2 : 4);

// ---- Applying changes ----

/**
 * Applies a style change to the selected annotation (previewed, or one undo step when
 * `final`) or, with nothing selected, to the active tool's style.
 */
function changeStyle(change: Partial<Style>, final: boolean) {
  if (state.readOnly) return;
  const target = inspectorTarget();
  if (!target) return;
  const selected = findAnnotation(state.history.present, state.selectedId);
  if (selected) {
    const restyled = restyleAnnotation(selected, change);
    const next = replaceAnnotation(state.history.present, restyled);
    if (final) {
      commitEdit(next);
      rememberToolStyle(restyled.kind, styleOf(restyled));
    } else {
      state.draft = next;
      requestRender();
      updateInspector();
    }
    return;
  }
  const style = styleFor(target.kind, { ...target.style, ...change });
  state.toolStyles[target.kind] = style;
  if (final) rememberToolStyle(target.kind, style);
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
  const target = inspectorTarget();
  if (!target) return;
  if (color === null) changeStyle({ strokeWidth: 0 }, final);
  else if (target.style.strokeWidth === 0) changeStyle({ color, strokeWidth: outlineWidthAfterNone(target.kind) }, final);
  else changeStyle({ color }, final);
}

function setFill(on: boolean) {
  const target = inspectorTarget();
  if (!target) return;
  if (!on) {
    changeStyle({ fillColor: undefined, fillOpacity: undefined }, true);
    return;
  }
  // Labels start with a solid fill that their text reads well on; shapes start with a
  // soft fill in their outline colour, so the shape stays see-through, which is the
  // usual reason to fill one.
  const remembered = state.toolStyles[target.kind];
  const labelFill = contrastingTextColor(target.style.textColor ?? target.style.color);
  const fillColor = remembered?.fillColor ?? (isLabelKind(target.kind) ? labelFill : target.style.color);
  const fillOpacity = remembered?.fillOpacity ?? (isLabelKind(target.kind) ? 1 : 0.25);
  changeStyle({ fillColor, fillOpacity }, true);
}

const isLabelKind = (kind: string) => kind === 'text' || kind === 'callout' || kind === 'step';

/** Applies a font size to new labels (remembered) and to the selected label. */
function changeFontSize(size: number) {
  if (state.readOnly) return;
  state.defaultFontSize = labelTools.saveDefaultFontSize(size);
  const selected = findAnnotation(state.history.present, state.selectedId);
  if (selected && isLabelAnnotation(selected)) {
    commitEdit(replaceAnnotation(state.history.present, { ...selected, fontSize: state.defaultFontSize }));
  } else updateInspector();
}

// ---- Showing the target ----

/** Marks the swatch of `color` (or the "none" swatch for null) as the current one. */
function showSwatch(row: HTMLElement, color: string | null) {
  for (const swatch of row.querySelectorAll<HTMLButtonElement>('.swatch')) {
    const value = swatch.dataset.color ?? null;
    swatch.classList.toggle('current', value === color);
    swatch.setAttribute('aria-pressed', String(value === color));
  }
  const picker = row.querySelector<HTMLInputElement>('input[type=color]');
  if (picker && color !== null && document.activeElement !== picker) picker.value = color;
}

function showRange(input: HTMLInputElement, output: HTMLOutputElement, value: number, unit: string) {
  // Leave a slider alone while it is being dragged.
  if (document.activeElement !== input) input.value = String(value);
  output.textContent = `${Math.round(value * 10) / 10}${unit}`;
}

/** Shows the sections that apply to the selection or the active tool, with their values. */
export function updateInspector() {
  const target = inspectorTarget();
  const { inspector: panel } = ui;
  panel.fields.disabled = state.readOnly;
  const kind = target?.kind ?? (state.tool === 'crop' ? 'crop' : '');
  const name = KIND_NAMES[kind] ?? '';

  panel.title.textContent = name || 'Nothing selected';
  panel.icon.setAttribute('href', `#icon-${kind || 'select'}`);
  panel.hint.textContent = !target
    ? kind === 'crop'
      ? 'Drag the handles, move the area, or draw a new one. Enter or a double-click applies it; Esc cancels.'
      : 'Select an annotation to change its look, or pick a tool to set the look of the next one.'
    : target.selected
      ? `Changes apply to this ${name.toLowerCase()} and to new ones.`
      : `The look of the next ${name.toLowerCase()} you add.`;

  const style = target?.style;
  const has = (test: (kind: string) => boolean) => target !== null && test(target.kind);
  const isRedaction = kind === 'blur' || kind === 'pixelate';
  const outlined = has((k) => k !== 'blur' && k !== 'pixelate');
  panel.quickSection.hidden = !target || isRedaction;
  panel.textSection.hidden = !has(supportsTextColor);
  panel.outlineSection.hidden = !outlined;
  panel.fillSection.hidden = !has(supportsFill);
  panel.headsSection.hidden = !has((k) => k === 'arrow');
  panel.redactionSection.hidden = !isRedaction;
  panel.cropSection.hidden = kind !== 'crop' || target !== null;
  panel.arrangeSection.hidden = !target?.selected;
  if (!target || !style) return;
  showQuickStyles(target.kind);

  if (supportsTextColor(target.kind)) {
    showSwatch(panel.textSwatches, style.textColor ?? style.color);
    const annotation = selectedAnnotation();
    labelTools.showFontSize(ui.fontSizeSelect, annotation && 'fontSize' in annotation ? annotation.fontSize : state.defaultFontSize);
  }

  if (outlined) {
    const lineKind = target.kind === 'arrow' || target.kind === 'line';
    const highlight = target.kind === 'highlight';
    panel.outlineTitle.textContent = lineKind ? 'Line' : highlight ? 'Colour' : 'Outline';
    // Only closed shapes and labels can do without an outline.
    panel.outlineNone.hidden = !supportsFill(target.kind);
    showSwatch(panel.outlineSwatches, style.strokeWidth === 0 && supportsFill(target.kind) ? null : style.color);
    panel.widthRow.hidden = highlight;
    panel.widthInput.min = lineKind ? '1' : '0';
    showRange(panel.widthInput, panel.widthOutput, style.strokeWidth, ' px');
  }

  if (supportsFill(target.kind)) {
    const filled = style.fillColor !== undefined;
    panel.fillSwitch.checked = filled;
    panel.fillBody.classList.toggle('off', !filled);
    showSwatch(panel.fillSwatches, style.fillColor ?? null);
    showRange(panel.opacityInput, panel.opacityOutput, Math.round((style.fillOpacity ?? 1) * 100), ' %');
  }

  if (target.kind === 'arrow') {
    for (const button of panel.headButtons) {
      button.setAttribute('aria-pressed', String(button.dataset.heads === (style.arrowHeads ?? 'end')));
    }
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

/** Applies a quick style to the selected annotation (one undo step) or to the active tool. */
function applyQuick(quickStyle: Style) {
  if (state.readOnly) return;
  const target = inspectorTarget();
  if (!target) return;
  const style = applyQuickStyle(target.kind, target.style, quickStyle);
  const selected = findAnnotation(state.history.present, state.selectedId);
  if (selected) commitEdit(replaceAnnotation(state.history.present, { ...selected, style }));
  rememberToolStyle(target.kind, style);
  updateInspector();
}

function saveCurrentAsQuickStyle() {
  const target = inspectorTarget();
  if (!target || state.readOnly) return;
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
function wireRange(input: HTMLInputElement, toChange: (value: number) => Partial<Style>) {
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
    const target = inspectorTarget();
    if (fillColor === null || !target) return;
    // Picking a colour switches the fill on.
    const fillOpacity = target.style.fillOpacity ?? (isLabelKind(target.kind) ? 1 : 0.25);
    changeStyle({ fillColor, fillOpacity }, final);
  });
  buildSwatches(panel.textSwatches, 'Text', (textColor, final) => {
    if (textColor !== null) changeStyle({ textColor }, final);
  });
  wireRange(panel.widthInput, (strokeWidth) => ({ strokeWidth }));
  wireRange(panel.opacityInput, (percent) => ({ fillOpacity: percent / 100 }));
  panel.fillSwitch.addEventListener('change', () => {
    setFill(panel.fillSwitch.checked);
    panel.fillSwitch.blur();
  });
  for (const button of panel.headButtons) {
    button.addEventListener('click', () => {
      changeStyle({ arrowHeads: button.dataset.heads as ArrowHeads }, true);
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

