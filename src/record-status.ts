// What the recording bar says and which buttons it has. Pure logic, with tests.
import { formatDuration } from './duration.ts';

/** Mirrors `SourceState` in `recording/mod.rs`. */
export type SourceState = 'off' | 'on' | 'stopped' | 'missing';

/** Mirrors `RecordStatus` in `record_session.rs`. */
export type RecordStatus =
  | { phase: 'countdown'; secondsLeft: number; sound: boolean; microphone: boolean; soundLocked: boolean }
  | { phase: 'recording'; seconds: number; sound: { computer: SourceState; microphone: SourceState }; note: string | null }
  | { phase: 'saving' }
  | { phase: 'message'; text: string };

export type BarAction = 'stop' | 'cancel' | 'close' | 'soundOn' | 'soundOff' | 'microphoneOn' | 'microphoneOff';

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
  /** Marks the text, because a sound that was wanted is not being recorded. */
  warning?: boolean;
}

/** Names the sound being recorded, and any that should be but is not. */
function describeSound({ computer, microphone }: { computer: SourceState; microphone: SourceState }) {
  const recorded = [computer === 'on' && 'sound', microphone === 'on' && 'microphone'].filter(Boolean);
  const lost = [
    computer === 'stopped' && 'sound has stopped',
    microphone === 'stopped' && 'microphone has stopped',
    microphone === 'missing' && 'no microphone',
  ].filter(Boolean);
  const nothing = recorded.length === 0 && lost.length === 0;
  const parts = nothing ? ['no sound'] : [recorded.length > 0 && `with ${recorded.join(' and ')}`, ...lost].filter(Boolean);
  return { text: parts.join(', '), warning: lost.length > 0 };
}

export function barContent(status: RecordStatus): BarContent {
  switch (status.phase) {
    case 'countdown': {
      const sound: BarButton = {
        label: status.sound ? 'Sound: on' : 'Sound: off',
        action: status.sound ? 'soundOff' : 'soundOn',
        disabled: status.soundLocked,
        title: 'Record what the speakers play',
      };
      const microphone: BarButton = {
        label: status.microphone ? 'Mic: on' : 'Mic: off',
        action: status.microphone ? 'microphoneOff' : 'microphoneOn',
        disabled: status.soundLocked,
        title: 'Record the microphone',
      };
      const text = status.secondsLeft > 0 ? `Recording starts in ${status.secondsLeft}` : 'Starting…';
      return { text, buttons: [sound, microphone, { label: 'Cancel', action: 'cancel' }], live: false };
    }
    case 'recording': {
      const sound = describeSound(status.sound);
      return {
        text: status.note ?? `${formatDuration(status.seconds)} · ${sound.text}`,
        buttons: [
          { label: 'Stop', action: 'stop', primary: true, title: 'Stop and save (also the capture hotkey)' },
          { label: 'Cancel', action: 'cancel', title: 'Stop and delete the recording' },
        ],
        live: true,
        warning: sound.warning,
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
