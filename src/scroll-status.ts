// What the scrolling capture bar shows for each status. Pure, with tests; the page itself
// is `scroll-control.ts`.

/** Mirrors `ScrollStatus` in `scroll_capture.rs`. */
export interface ScrollStatus {
  phase:
    | 'scrolling'
    | 'paused'
    | 'stuck'
    | 'lost'
    | 'limitReached'
    | 'manual'
    | 'manualLost'
    | 'manualAbove'
    | 'manualUnknown'
    | 'saving'
    | 'failed';
  /** Height of the stitched image so far, in pixels. */
  height: number;
  width: number;
  /** Why the capture failed; only with `failed`. */
  error?: string | null;
}

export interface BarButton {
  label: string;
  /** What `scroll_capture_request` is asked to do. */
  action: 'stop' | 'cancel' | 'manual';
  primary?: boolean;
}

const CANCEL: BarButton = { label: 'Cancel', action: 'cancel' };
const STOP: BarButton = { label: 'Stop', action: 'stop', primary: true };
const DONE: BarButton = { label: 'Done', action: 'stop', primary: true };
/** The choices when the app cannot scroll on by itself. */
const GO_ON: BarButton[] = [
  { label: 'Scroll by hand', action: 'manual', primary: true },
  { label: 'Save as is', action: 'stop' },
  CANCEL,
];

export function barContent(status: ScrollStatus): { text: string; buttons: BarButton[] } {
  const size = `${status.width} × ${status.height} px`;
  switch (status.phase) {
    case 'scrolling':
      return { text: `Scrolling, leave the mouse still… ${size}`, buttons: [STOP, CANCEL] };
    case 'paused':
      return { text: 'Paused. Rest the mouse on the area or on this text to go on', buttons: [STOP, CANCEL] };
    case 'stuck':
      return { text: 'Could not scroll this. Scroll it yourself?', buttons: GO_ON };
    case 'lost':
      return { text: 'Lost the place. Go on yourself?', buttons: GO_ON };
    case 'limitReached':
      return { text: `Too long: the rest is not in the image · ${size}`, buttons: [{ ...STOP, label: 'Save now' }, CANCEL] };
    case 'manual':
      return { text: `Scroll down slowly, then press Done · ${size}`, buttons: [DONE, CANCEL] };
    case 'manualLost':
      return { text: `Too fast: scroll back up a little · ${size}`, buttons: [DONE, CANCEL] };
    case 'manualAbove':
      return { text: `Scroll down to go on · ${size}`, buttons: [DONE, CANCEL] };
    case 'manualUnknown':
      return { text: `Lost the place: go back to the last part captured · ${size}`, buttons: [DONE, CANCEL] };
    case 'saving':
      return { text: `Saving ${size}…`, buttons: [] };
    case 'failed':
      return {
        text: `Scrolling capture failed. ${status.error ?? ''}`.trim(),
        buttons: [{ label: 'Close', action: 'cancel', primary: true }],
      };
  }
}

/** True when both lists show the same buttons, so the ones on screen can stay. */
export function sameButtons(a: BarButton[], b: BarButton[]): boolean {
  return a.length === b.length && a.every((button, i) => button.label === b[i].label && button.action === b[i].action);
}
