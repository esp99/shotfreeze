// The help line at the top of the capture overlay. Pure text, with tests.

export interface HintState {
  /** `choosing`: nothing selected yet. `dragging`: the mouse is held down, here or on another monitor. */
  step: 'choosing' | 'dragging' | 'adjusting';
  /** Scrolling capture mode is on. */
  scrolling: boolean;
  /** How the overlay was opened; see `OverlayFrame.start` in `overlay.ts`. */
  start: 'any' | 'window' | 'scrolling' | 'recording';
}

export function hintText({ step, scrolling, start }: HintState): string {
  if (step === 'dragging') return '';
  if (start === 'recording') {
    return step === 'adjusting'
      ? 'Drag the edges to adjust · Enter to start recording · Esc to select again'
      : 'Record a video · Drag over the area or click a window · Shift to adjust · F this whole monitor · Esc to cancel';
  }
  if (step === 'adjusting') {
    return scrolling
      ? 'Drag the edges to adjust · Enter to start scrolling down from here · Esc to select again'
      : 'Drag the edges to adjust · Enter to capture · S scrolling capture · Esc to select again';
  }
  if (scrolling) {
    const escape = start === 'scrolling' ? 'Esc to cancel' : 'Esc to go back';
    return `Scrolling capture, down from what you see now · Click the window or drag over the part that scrolls · ${escape}`;
  }
  if (start === 'window') {
    return 'Click a window to capture it (hold Ctrl for a control) · Shift-click to adjust · F full screen · A all monitors · Esc to cancel';
  }
  return 'Click a window to capture it (hold Ctrl for a control) · Drag to select an area · Shift to adjust · S scrolling capture · F full screen · A all monitors · Esc to cancel';
}
