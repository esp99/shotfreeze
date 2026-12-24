// What the recording bar says and which buttons it has. Pure logic, with tests.
import { formatDuration } from './duration.ts';

/** Mirrors `RecordStatus` in `record_session.rs`. */
export type RecordStatus =
  | { phase: 'countdown'; secondsLeft: number; sound: boolean; soundLocked: boolean }
  | { phase: 'recording'; seconds: number; sound: boolean; note: string | null }
  | { phase: 'saving' }
  | { phase: 'message'; text: string };

export type BarAction = 'stop' | 'cancel' | 'close' | 'soundOn' | 'soundOff';

export interface BarButton {
  label: string;
  action: BarAction;
  primary?: boolean;
  disabled?: boolean;
  title?: string;
}

export interface BarContent {
  text: string;
  buttons: BarButton[];
  /** Shows the red dot. */
  live: boolean;
}

export function barContent(status: RecordStatus): BarContent {
  switch (status.phase) {
    case 'countdown': {
      const sound: BarButton = {
        label: status.sound ? 'Sound: on' : 'Sound: off',
        action: status.sound ? 'soundOff' : 'soundOn',
        disabled: status.soundLocked,
        title: 'Include computer sound (the microphone is not recorded)',
      };
      const text = status.secondsLeft > 0 ? `Recording starts in ${status.secondsLeft}` : 'Starting…';
      return { text, buttons: [sound, { label: 'Cancel', action: 'cancel' }], live: false };
    }
    case 'recording': {
      const sound = status.sound ? 'with sound' : 'no sound';
      return {
        text: status.note ?? `${formatDuration(status.seconds)} · ${sound}`,
        buttons: [
          { label: 'Stop', action: 'stop', primary: true, title: 'Stop and save (also the capture hotkey)' },
          { label: 'Cancel', action: 'cancel', title: 'Stop and delete the recording' },
        ],
        live: true,
      };
    }
    case 'saving':
      return { text: 'Saving the recording…', buttons: [], live: false };
    case 'message':
      return { text: status.text, buttons: [{ label: 'Close', action: 'close', primary: true }], live: false };
  }
}

/** True when both lists show the same buttons, so the ones on screen can stay. */
export function sameButtons(a: BarButton[], b: BarButton[]): boolean {
  return a.length === b.length && a.every((button, i) => button.label === b[i].label && button.disabled === b[i].disabled);
}
