// Countdown of a delayed capture: a small bar in a corner of the screen.
//
// Rust (`capture_options.rs`) runs the countdown and sends the seconds left with the
// `capture-countdown` event. The window never takes keyboard focus and is excluded from
// screen capture; Cancel ends the countdown.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import { captureTypeLabel, type CaptureType } from './capture-types.ts';

/** Mirrors `CountdownStatus` in `capture_options.rs`. */
interface CountdownStatus {
  captureType: CaptureType;
  secondsLeft: number;
}

const seconds = document.querySelector<HTMLSpanElement>('#seconds')!;
const message = document.querySelector<HTMLSpanElement>('#message')!;

function show(status: CountdownStatus | null) {
  if (!status) return;
  seconds.textContent = String(status.secondsLeft);
  message.textContent = `${captureTypeLabel(status.captureType)} capture in`;
}

document.querySelector<HTMLButtonElement>('#cancel')!.addEventListener('click', () => invoke('cancel_capture_countdown'));
window.addEventListener('contextmenu', (event) => event.preventDefault());
await listen<CountdownStatus>('capture-countdown', (event) => show(event.payload));
show(await invoke<CountdownStatus | null>('capture_countdown_status'));
