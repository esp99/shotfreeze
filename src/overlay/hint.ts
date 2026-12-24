// The help line of the capture overlay, below the capture bar. Pure text, with tests.
// The shortcuts F, A, S, and V are in the tooltips of the bar's buttons.
import type { CaptureChoice } from './bar.ts';

export interface HintState {
  /** `choosing`: nothing selected yet. `dragging`: the mouse is held down, here or on another monitor. */
  step: 'choosing' | 'dragging' | 'adjusting';
  choice: CaptureChoice;
}

export function hintText({ step, choice }: HintState): string {
  if (step === 'dragging') return '';
  const scrolling = choice.pick === 'scrolling';
  if (step === 'adjusting') {
    const enter = choice.video
      ? 'Enter to start recording'
      : scrolling
        ? 'Enter to start scrolling down from here'
        : 'Enter to capture';
    return `Drag the edges to adjust · ${enter} · Esc to select again`;
  }
  if (scrolling) {
    const escape = choice.beforeScrolling ? 'Esc to go back' : 'Esc to cancel';
    return `Scrolling capture, down from what you see now · Click the window or drag over the part that scrolls · ${escape}`;
  }
  const what = choice.video ? 'record' : 'capture';
  // Controls can only be captured, not recorded.
  const control = choice.video ? '' : ' (hold Ctrl for a control)';
  if (choice.pick === 'window') return `Click a window to ${what} it${control} · Shift-click to adjust · Esc to cancel`;
  return `Drag over the area to ${what}, or click a window${control} · Shift to adjust · Esc to cancel`;
}
