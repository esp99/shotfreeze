// Quick styles (TASK-34): ready-made looks shown in the style panel as small previews.
// A few are built in; the user can save the current look as another one, kept in
// settings.json. Pure logic, so it can be tested; inspector.ts draws and wires them.
import {
  type Annotation,
  type Style,
  contrastingTextColor,
  isHexColor,
  sanitizeStyle,
  styleFor,
} from './model.ts';

export interface QuickStyle {
  name: string;
  /** A complete look. Kinds take what applies to them (see `applyQuickStyle`). */
  style: Style;
}

/** At most this many saved quick styles; the oldest go first. */
export const MAX_SAVED_QUICK_STYLES = 24;

/** Built-in looks. Our own choice of colours from the editor's palette. */
export const BUILT_IN_QUICK_STYLES: readonly QuickStyle[] = [
  { name: 'Red outline', style: { color: '#e5484d', strokeWidth: 4, textColor: '#e5484d', arrowHeads: 'end' } },
  { name: 'Red, soft fill', style: { color: '#e5484d', strokeWidth: 4, fillColor: '#e5484d', fillOpacity: 0.2, textColor: '#e5484d' } },
  { name: 'Marker', style: { color: '#ffc53d', strokeWidth: 0, fillColor: '#ffc53d', fillOpacity: 0.45, textColor: '#1c2024' } },
  { name: 'Blue bold', style: { color: '#0090ff', strokeWidth: 8, textColor: '#0090ff', arrowHeads: 'end' } },
  { name: 'Dark label', style: { color: '#1c2024', strokeWidth: 0, fillColor: '#1c2024', fillOpacity: 1, textColor: '#ffffff' } },
  { name: 'Sticky note', style: { color: '#1c2024', strokeWidth: 1, fillColor: '#ffc53d', fillOpacity: 1, textColor: '#1c2024' } },
  { name: 'Green, thin', style: { color: '#30a46c', strokeWidth: 2, textColor: '#30a46c', arrowHeads: 'both' } },
  { name: 'White on dark', style: { color: '#ffffff', strokeWidth: 3, fillColor: '#1c2024', fillOpacity: 0.7, textColor: '#ffffff' } },
];

/**
 * The style an annotation of `kind` gets from a quick style. The quick style's outline and
 * fill replace the current ones (a look without a fill removes the fill). Lines and arrows
 * keep their width when the look has no outline, and their heads when it names none;
 * labels keep their text colour when the look has none.
 */
export function applyQuickStyle(kind: string, current: Style, quick: Style): Style {
  const isLine = kind === 'arrow' || kind === 'line';
  const style: Style = {
    color: quick.color,
    strokeWidth: isLine && quick.strokeWidth === 0 ? current.strokeWidth : quick.strokeWidth,
  };
  if (quick.fillColor !== undefined) {
    style.fillColor = quick.fillColor;
    style.fillOpacity = quick.fillOpacity ?? 1;
  }
  style.textColor = quick.textColor ?? current.textColor ?? (quick.fillColor ? contrastingTextColor(quick.fillColor) : quick.color);
  const heads = quick.arrowHeads ?? current.arrowHeads;
  if (heads) style.arrowHeads = heads;
  return styleFor(kind, style);
}

/** Reads the saved quick styles from settings, dropping anything unusable. */
export function sanitizeQuickStyles(raw: unknown): QuickStyle[] {
  if (!Array.isArray(raw)) return [];
  const result: QuickStyle[] = [];
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const record = item as Record<string, unknown>;
    if (typeof record.style !== 'object' || record.style === null) continue;
    if (!isHexColor((record.style as Record<string, unknown>).color)) continue;
    const name = typeof record.name === 'string' && record.name.trim() !== '' ? record.name.trim() : `Saved ${result.length + 1}`;
    const style = sanitizeStyle(record.style);
    delete style.fill;
    result.push({ name, style });
  }
  return result.slice(-MAX_SAVED_QUICK_STYLES);
}

/** The saved list with `style` added at the end, named "Saved n" (n not yet in use). */
export function addQuickStyle(saved: readonly QuickStyle[], style: Style): QuickStyle[] {
  const used = new Set(saved.map((quick) => quick.name));
  let number = saved.length + 1;
  while (used.has(`Saved ${number}`)) number++;
  const { fill: _legacy, ...clean } = style;
  return [...saved, { name: `Saved ${number}`, style: clean }].slice(-MAX_SAVED_QUICK_STYLES);
}

export function removeQuickStyle(saved: readonly QuickStyle[], index: number): QuickStyle[] {
  return saved.filter((_quick, position) => position !== index);
}

/** Size of a preview in its own units; inspector.ts draws it at half size in CSS pixels. */
export const PREVIEW_WIDTH = 128;
export const PREVIEW_HEIGHT = 80;

/** A sample annotation of `kind` in `style` that fills a preview, for drawing with render.ts. */
export function previewAnnotation(kind: string, style: Style): Annotation {
  // Thick outlines would swallow a small preview, so they are drawn thinner.
  const shown: Style = { ...style, strokeWidth: Math.min(style.strokeWidth, 10) };
  const id = `preview-${kind}`;
  const fontSize = 26;
  switch (kind) {
    case 'arrow':
    case 'line':
      return { id, kind, start: { x: 20, y: 64 }, end: { x: 108, y: 16 }, style: shown };
    case 'text':
      return { id, kind, x: 30, y: 24, text: 'Aa', fontSize, style: shown };
    case 'callout':
      return { id, kind, x: 36, y: 8, text: 'Aa', fontSize, tail: { x: 14, y: 74 }, style: shown };
    case 'step':
      return { id, kind, x: 64, y: 40, fontSize, style: shown };
    case 'ellipse':
    case 'highlight':
      return { id, kind, x: 16, y: 14, width: 96, height: 52, style: shown };
    default:
      return { id, kind: 'rectangle', x: 16, y: 14, width: 96, height: 52, style: shown };
  }
}

