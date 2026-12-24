// Capture options panel: pick a capture type and a delay, then Capture.
//
// Rust (`capture_options.rs`) remembers the choice, closes this window, and runs the
// capture or its countdown.
import { invoke } from '@tauri-apps/api/core';
import { CAPTURE_TYPES, DELAYS, type CaptureOptions, type CaptureType } from './capture-types.ts';

const form = document.querySelector<HTMLFormElement>('#options')!;
const typeList = document.querySelector<HTMLFieldSetElement>('#types')!;
const delayList = document.querySelector<HTMLDivElement>('#delay-options')!;
const soundRow = document.querySelector<HTMLDivElement>('#sound')!;
const recordSound = document.querySelector<HTMLInputElement>('#record-sound')!;
const recordMicrophone = document.querySelector<HTMLInputElement>('#record-microphone')!;
const errorText = document.querySelector<HTMLParagraphElement>('#error')!;

function radio(name: string, value: string, label: string, description?: string): HTMLLabelElement {
  const option = document.createElement('label');
  option.className = 'option';
  const input = document.createElement('input');
  input.type = 'radio';
  input.name = name;
  input.value = value;
  const text = document.createElement('span');
  text.className = 'label';
  text.textContent = label;
  option.append(input, text);
  if (description) {
    const detail = document.createElement('span');
    detail.className = 'description';
    detail.textContent = description;
    option.append(detail);
  }
  return option;
}

for (const info of CAPTURE_TYPES) typeList.append(radio('type', info.type, info.label, info.description));
for (const seconds of DELAYS) delayList.append(radio('delay', String(seconds), seconds === 0 ? 'None' : `${seconds} s`));

function choose(name: string, value: string) {
  const input = form.querySelector<HTMLInputElement>(`input[name="${name}"][value="${value}"]`);
  // A remembered value the panel does not offer (from another version) falls back to the first.
  (input ?? form.querySelector<HTMLInputElement>(`input[name="${name}"]`)!).checked = true;
}

function chosen(name: string): string {
  return form.querySelector<HTMLInputElement>(`input[name="${name}"]:checked`)!.value;
}

const last = await invoke<CaptureOptions>('get_capture_options');
choose('type', last.captureType);
choose('delay', String(last.delaySeconds));
recordSound.checked = last.recordSound;
recordMicrophone.checked = last.recordMicrophone;
const showSoundSwitches = () => soundRow.classList.toggle('unused', chosen('type') !== 'video');
showSoundSwitches();
typeList.addEventListener('change', showSoundSwitches);
document.querySelector<HTMLButtonElement>('#start')!.focus();

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  const options: CaptureOptions = {
    captureType: chosen('type') as CaptureType,
    delaySeconds: Number(chosen('delay')),
    recordSound: recordSound.checked,
    recordMicrophone: recordMicrophone.checked,
  };
  try {
    await invoke('start_capture_with_options', { options });
  } catch (error) {
    errorText.textContent = String(error);
    errorText.hidden = false;
  }
});

const close = () => invoke('close_capture_options');
document.querySelector<HTMLButtonElement>('#cancel')!.addEventListener('click', close);
window.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') close();
});
// Double-clicking a type starts it right away.
typeList.addEventListener('dblclick', () => form.requestSubmit());
window.addEventListener('contextmenu', (event) => event.preventDefault());
