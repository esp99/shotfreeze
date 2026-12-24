// The capture types the capture options panel offers, in the order shown. Each `type`
// matches a `CaptureType` in `settings.rs`. A new type is
// one more entry here, one more variant there, and one more branch in
// `capture_options::begin_capture`.

export type CaptureType = 'region' | 'window' | 'monitor' | 'allMonitors' | 'scrolling' | 'video';

export interface CaptureTypeInfo {
  type: CaptureType;
  label: string;
  description: string;
}

export const CAPTURE_TYPES: CaptureTypeInfo[] = [
  { type: 'region', label: 'Region', description: 'Drag an area or click a window, as with the hotkey' },
  { type: 'window', label: 'Window', description: 'Click the window (Ctrl: the control) to capture' },
  { type: 'monitor', label: 'Full screen', description: 'The whole monitor under the pointer' },
  { type: 'allMonitors', label: 'All monitors', description: 'Every monitor as one image' },
  { type: 'scrolling', label: 'Scrolling', description: 'Click or drag over content taller than the screen' },
  { type: 'video', label: 'Video', description: 'Record an area, a window, or a whole monitor' },
];

/** Delays offered, in seconds. 0 captures at once. */
export const DELAYS = [0, 3, 5, 10];

/** Mirrors `CaptureOptions` in `settings.rs`. */
export interface CaptureOptions {
  captureType: CaptureType;
  delaySeconds: number;
  /** Whether a video records the computer's sound. */
  recordSound: boolean;
  /** Whether a video records the microphone. */
  recordMicrophone: boolean;
}

export function captureTypeLabel(type: CaptureType): string {
  return CAPTURE_TYPES.find((info) => info.type === type)?.label ?? 'Capture';
}
