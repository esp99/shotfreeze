// What render.ts paints for an annotation, worked out from its style (TASK-32): the
// outline, the fill, the text colour, and the arrow heads. Pure logic, so tests can check
// that old and new edits.json styles produce the right drawing inputs. The editor canvas,
// Copy and Export all draw through render.ts, so they all paint the same thing.

import { type Annotation, styleOf, supportsFill } from './model.ts';

export interface Paint {
  /** The outline (or the line of arrows and lines), or null for none. */
  outline: { color: string; width: number } | null;
  /** The fill under the outline, or null for none. `opacity` is 0 to 1. */
  fill: { color: string; opacity: number } | null;
  /** Colour of a label's text or a step's number. */
  textColor: string;
  /** Which ends of an arrow get a head. */
  heads: { start: boolean; end: boolean };
}

export function paintOf(annotation: Annotation): Paint {
  const style = styleOf(annotation);
  const heads = annotation.kind === 'arrow' ? style.arrowHeads ?? 'end' : 'none';
  return {
    outline: style.strokeWidth > 0 ? { color: style.color, width: style.strokeWidth } : null,
    fill:
      supportsFill(annotation.kind) && style.fillColor !== undefined
        ? { color: style.fillColor, opacity: style.fillOpacity ?? 1 }
        : null,
    textColor: style.textColor ?? style.color,
    heads: { start: heads === 'both', end: heads === 'end' || heads === 'both' },
  };
}
