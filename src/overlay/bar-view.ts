// The capture bar on screen: wires its buttons and shows the current choice. What the
// buttons mean is in `bar.ts`; `overlay.ts` carries the actions out.
import { barItems, type BarAction, type CaptureChoice, type RecordedSound } from './bar.ts';

const bar = document.querySelector<HTMLDivElement>('#bar')!;
const delayMenu = document.querySelector<HTMLDivElement>('#delay-menu')!;
const delayButton = bar.querySelector<HTMLButtonElement>('[data-action="delay"]')!;
const soundState = document.querySelector<HTMLSpanElement>('#sound-state')!;
const microphoneState = document.querySelector<HTMLSpanElement>('#microphone-state')!;

export interface BarHandlers {
  act: (action: Exclude<BarAction, 'delay'>) => void;
  delay: (seconds: number) => void;
  pointerEntered: () => void;
}

export function installBar(handlers: BarHandlers) {
  bar.addEventListener('pointerenter', handlers.pointerEntered);
  // Keeps the keyboard focus off the buttons, so Enter still confirms a selection after
  // a click on the bar. Tab reaches the buttons as usual.
  bar.addEventListener('mousedown', (event) => event.preventDefault());
  bar.addEventListener('click', (event) => {
    const button = (event.target as Element).closest('button');
    if (!button) return;
    const wasOpen = isDelayMenuOpen();
    closeDelayMenu();
    if (button.dataset.seconds) {
      handlers.delay(Number(button.dataset.seconds));
    } else if (button.dataset.action === 'delay') {
      if (!wasOpen) openDelayMenu();
    } else {
      handlers.act(button.dataset.action as Exclude<BarAction, 'delay'>);
    }
  });
}

export function showBar(choice: CaptureChoice, sound: RecordedSound, atBottom: boolean) {
  bar.hidden = false;
  bar.classList.toggle('at-bottom', atBottom);
  bar.classList.toggle('video', choice.video);
  soundState.textContent = sound.computer ? 'on' : 'off';
  microphoneState.textContent = sound.microphone ? 'on' : 'off';
  for (const [action, item] of Object.entries(barItems(choice, sound))) {
    const button = bar.querySelector<HTMLButtonElement>(`[data-action="${action}"]`)!;
    button.hidden = !item.visible;
    if (item.pressed !== undefined) button.setAttribute('aria-pressed', String(item.pressed));
    if (item.title) button.title = item.title;
  }
}

export function hideBar() {
  bar.hidden = true;
  closeDelayMenu();
}

/** The height the bar takes at the top or bottom of the page, in CSS pixels. */
export function barReach(): number {
  return bar.offsetHeight + 24;
}

export function isDelayMenuOpen(): boolean {
  return !delayMenu.hidden;
}

function openDelayMenu() {
  delayMenu.hidden = false;
  delayButton.setAttribute('aria-expanded', 'true');
}

export function closeDelayMenu() {
  delayMenu.hidden = true;
  delayButton.setAttribute('aria-expanded', 'false');
}
