// What the capture overlay is about to capture, and how the capture bar and the shortcuts
// change it. Pure logic, with tests; the bar on screen is in `bar-view.ts`.
import type { DesktopRect } from './selection.ts';

/** Mirrors `OverlayStart` in `overlay.rs`: how the overlay opens. */
export type OverlayStart = 'any' | 'window' | 'scrolling' | 'recording' | 'recordingWindow';

/**
 * `any`: drag an area or click a window. `window`: click a window; a drag does not draw.
 * `scrolling`: click or drag over content taller than the screen.
 */
export type Pick = 'any' | 'window' | 'scrolling';

export interface CaptureChoice {
  /** Record a video instead of taking a screenshot. */
  video: boolean;
  pick: Pick;
  /** Where Esc goes from scrolling mode; null when the overlay was opened in it. */
  beforeScrolling: Exclude<Pick, 'scrolling'> | null;
}

export function choiceFromStart(start: OverlayStart): CaptureChoice {
  return {
    video: start === 'recording' || start === 'recordingWindow',
    pick: start === 'scrolling' ? 'scrolling' : start === 'window' || start === 'recordingWindow' ? 'window' : 'any',
    beforeScrolling: null,
  };
}

/** The start that opens the overlay with this choice again, after a delay. */
export function startFromChoice({ video, pick }: CaptureChoice): OverlayStart {
  if (video) return pick === 'window' ? 'recordingWindow' : 'recording';
  return pick;
}

export function withPick(choice: CaptureChoice, pick: Pick): CaptureChoice {
  if (pick !== 'scrolling') return { ...choice, pick, beforeScrolling: null };
  // A video cannot scroll, and choosing scrolling twice must not forget the way back.
  if (choice.video || choice.pick === 'scrolling') return choice;
  return { ...choice, pick, beforeScrolling: choice.pick };
}

/** Leaves scrolling mode, for Esc and a second S. */
export function withoutScrolling(choice: CaptureChoice): CaptureChoice {
  return choice.pick === 'scrolling' ? withPick(choice, choice.beforeScrolling ?? 'any') : choice;
}

export function withVideo(choice: CaptureChoice, video: boolean): CaptureChoice {
  return video ? { ...withoutScrolling(choice), video } : { ...choice, video };
}

/** Scrolling captures and videos come from one monitor. */
export function needsOneMonitor(choice: CaptureChoice): boolean {
  return choice.video || choice.pick === 'scrolling';
}

/** The monitor that holds most of `area`, as `monitor_with_most_of` in `capture.rs`. */
export function monitorWithMostOf(monitors: DesktopRect[], area: DesktopRect): DesktopRect | null {
  let best: DesktopRect | null = null;
  let most = 0;
  for (const monitor of monitors) {
    const width = Math.min(monitor.x + monitor.width, area.x + area.width) - Math.max(monitor.x, area.x);
    const height = Math.min(monitor.y + monitor.height, area.y + area.height) - Math.max(monitor.y, area.y);
    if (width > 0 && height > 0 && width * height > most) {
      most = width * height;
      best = monitor;
    }
  }
  return best;
}

export type BarAction =
  | 'screenshot'
  | 'video'
  | Pick
  | 'monitor'
  | 'allMonitors'
  | 'sound'
  | 'microphone'
  | 'delay'
  | 'close';

export interface BarItem {
  visible: boolean;
  /** Marked as the current choice (or switched on); undefined for buttons that just act. */
  pressed?: boolean;
  /** Only given where it differs between screenshots and videos. */
  title?: string;
}

/** What a video records besides the picture. */
export interface RecordedSound {
  computer: boolean;
  microphone: boolean;
}

/** What every button of the bar shows for a choice. */
export function barItems(choice: CaptureChoice, sound: RecordedSound): Record<BarAction, BarItem> {
  const { video, pick } = choice;
  return {
    screenshot: { visible: true, pressed: !video },
    video: { visible: true, pressed: video },
    any: { visible: true, pressed: pick === 'any' },
    window: { visible: true, pressed: pick === 'window' },
    scrolling: { visible: !video, pressed: pick === 'scrolling' },
    monitor: { visible: true, title: video ? 'Record this whole monitor now (F)' : 'Capture this whole monitor now (F)' },
    allMonitors: { visible: !video },
    sound: { visible: video, pressed: sound.computer },
    microphone: { visible: video, pressed: sound.microphone },
    delay: { visible: true },
    close: { visible: true },
  };
}
