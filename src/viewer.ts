// Viewer window for a recording: play it, choose which part to keep, and export that part.
//
// The trim is saved right after every change (`save_trim`), so nothing is lost when the
// window closes. The recording itself is never changed; Export writes a new file.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';
import type { CaptureMetadata } from './captures.ts';
import { exportAsGif } from './gif-export.ts';
import {
  boundaryAtPosition, everything, fitted, formatFrameTime, FRAMES_PER_SECOND, frameAt, frameAtPosition, frameCount,
  isTrimmed, playFrom, positionOf, seekTime, type Trim, withLast, withStart,
} from './viewer/trim.ts';

const element = <T extends HTMLElement>(id: string) => document.querySelector<T>(`#${id}`)!;
const video = element<HTMLVideoElement>('video');
const timeline = element<HTMLDivElement>('timeline');
const track = element<HTMLDivElement>('track');
const kept = element<HTMLDivElement>('kept');
const playhead = element<HTMLDivElement>('playhead');
const startHandle = element<HTMLDivElement>('start-handle');
const endHandle = element<HTMLDivElement>('end-handle');
const playButton = element<HTMLButtonElement>('play');
const resetButton = element<HTMLButtonElement>('reset');
const exportButton = element<HTMLButtonElement>('export');
const exportGifButton = element<HTMLButtonElement>('export-gif');
const time = element<HTMLSpanElement>('time');
const message = element<HTMLSpanElement>('message');

const id = new URLSearchParams(location.search).get('id')!;
const recording = await invoke<CaptureMetadata>('get_capture', { id });

let count = 1;
let trim: Trim = everything(1);
/** The frame shown, or the one being sought while the video catches up. */
let frame = 0;
let exporting = false;

function say(text: string, isError = false) {
  message.textContent = text;
  message.classList.toggle('error', isError);
}

const fail = (error: unknown) => say(String(error), true);

function render() {
  const percent = (at: number) => `${positionOf(at, count) * 100}%`;
  kept.style.left = percent(trim.start);
  kept.style.right = `${100 - positionOf(trim.end, count) * 100}%`;
  startHandle.style.left = percent(trim.start);
  endHandle.style.left = percent(trim.end);
  playhead.style.left = percent(frame + 0.5);
  const trimmed = isTrimmed(trim, count);
  const length = formatFrameTime(trim.end - trim.start);
  time.textContent = `${formatFrameTime(frame)} / ${formatFrameTime(count)}${trimmed ? ` · keeps ${length}` : ''}`;
  playButton.textContent = video.paused ? 'Play' : 'Pause';
  resetButton.disabled = !trimmed;
  exportButton.textContent = exporting ? 'Cancel export' : 'Export…';
  exportGifButton.disabled = exporting;
  timeline.setAttribute('aria-valuemax', String(count - 1));
  timeline.setAttribute('aria-valuenow', String(frame));
  timeline.setAttribute('aria-valuetext', formatFrameTime(frame));
}

function seek(to: number) {
  frame = Math.min(Math.max(to, 0), count - 1);
  video.currentTime = seekTime(frame);
  render();
}

function setTrim(next: Trim) {
  trim = next;
  render();
}

function saveTrim() {
  invoke('save_trim', { id, trim: isTrimmed(trim, count) ? trim : null }).catch(fail);
}

async function togglePlay() {
  if (!video.paused) {
    video.pause();
    return;
  }
  const from = playFrom(frame, trim);
  if (from !== frame) seek(from);
  await video.play().catch(fail);
}

/** While playing: follows the video and stops at the end of the kept part. */
function follow() {
  if (video.paused) return;
  frame = frameAt(video.currentTime, count);
  if (frame >= trim.end - 1) {
    video.pause();
    seek(trim.end - 1);
    return;
  }
  render();
  requestAnimationFrame(follow);
}

video.addEventListener('play', () => {
  render();
  follow();
});
video.addEventListener('pause', render);
video.addEventListener('ended', () => seek(trim.end - 1));
video.addEventListener('click', () => void togglePlay());

// ---- Timeline ----

type Drag = 'position' | 'start' | 'end';
let drag: Drag | null = null;
/** From the pointer to the edge a handle stands for, so the handle does not jump when grabbed. */
let grabOffset = 0;

function dragTo(clientX: number) {
  const box = track.getBoundingClientRect();
  const position = (clientX + grabOffset - box.left) / box.width;
  if (drag === 'position') {
    seek(frameAtPosition(position, count));
  } else if (drag === 'start') {
    setTrim(withStart(trim, boundaryAtPosition(position, count)));
    seek(trim.start);
  } else if (drag === 'end') {
    setTrim(withLast(trim, boundaryAtPosition(position, count) - 1, count));
    seek(trim.end - 1);
  }
}

timeline.addEventListener('pointerdown', (event) => {
  if (event.button !== 0) return;
  drag = event.target === startHandle ? 'start' : event.target === endHandle ? 'end' : 'position';
  timeline.setPointerCapture(event.pointerId);
  video.pause();
  const box = track.getBoundingClientRect();
  const edge = drag === 'start' ? trim.start : trim.end;
  grabOffset = drag === 'position' ? 0 : box.left + positionOf(edge, count) * box.width - event.clientX;
  if (drag === 'position') dragTo(event.clientX);
});
timeline.addEventListener('pointermove', (event) => {
  if (drag) dragTo(event.clientX);
});
const endDrag = () => {
  if (drag === 'start' || drag === 'end') saveTrim();
  drag = null;
};
timeline.addEventListener('pointerup', endDrag);
timeline.addEventListener('pointercancel', endDrag);

// ---- Buttons and keys ----

function startHere() {
  setTrim(withStart(trim, frame));
  saveTrim();
}

function endHere() {
  setTrim(withLast(trim, frame, count));
  saveTrim();
}

async function exportOrCancel() {
  if (exporting) {
    await invoke('cancel_export', { id });
    return;
  }
  video.pause();
  exporting = true;
  say('');
  render();
  try {
    const path = await invoke<string | null>('export_recording', { id, range: trim });
    say(path ? `Exported ${path}` : 'Not exported');
  } catch (error) {
    fail(error);
  } finally {
    exporting = false;
    render();
  }
}

async function exportGif() {
  if (exporting) return;
  video.pause();
  say('');
  const path = await exportAsGif(id, trim);
  say(path ? `Exported ${path}` : 'Not exported');
}

playButton.addEventListener('click', () => void togglePlay());
element('set-start').addEventListener('click', startHere);
element('set-end').addEventListener('click', endHere);
resetButton.addEventListener('click', () => {
  setTrim(everything(count));
  saveTrim();
});
exportGifButton.addEventListener('click', () => void exportGif().catch(fail));
exportButton.addEventListener('click', () => void exportOrCancel());
element('copy-path').addEventListener('click', () =>
  invoke<string>('copy_capture_path', { id }).then((path) => say(`Copied ${path}`)).catch(fail),
);
element('reveal').addEventListener('click', () => invoke('reveal_capture', { id }).catch(fail));

window.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.key.toLowerCase() === 's') {
    event.preventDefault();
    if (!exporting) void exportOrCancel();
    return;
  }
  if (event.ctrlKey || event.altKey || event.metaKey) return;
  // Space on a focused button would press that button too.
  const step = event.shiftKey ? 1 : FRAMES_PER_SECOND;
  const actions: Record<string, () => void> = {
    ' ': () => void togglePlay(),
    ArrowLeft: () => seek(frame - step),
    ArrowRight: () => seek(frame + step),
    Home: () => seek(trim.start),
    End: () => seek(trim.end - 1),
    i: startHere,
    o: endHere,
  };
  const action = actions[event.key.length === 1 ? event.key.toLowerCase() : event.key];
  if (!action) return;
  event.preventDefault();
  if (!event.repeat || event.key.startsWith('Arrow')) action();
});
// Buttons act on the release of Space, which the key handler above already used.
window.addEventListener('keyup', (event) => {
  if (event.key === ' ') event.preventDefault();
});
window.addEventListener('contextmenu', (event) => event.preventDefault());

await listen<number>('export-progress', (event) => {
  if (exporting) say(`Exporting… ${Math.round(event.payload * 100)}%`);
});

video.addEventListener('error', () => fail(`This recording cannot be played. ${video.error?.message ?? ''}`));
video.addEventListener('loadedmetadata', async () => {
  count = frameCount(recording.durationMs === undefined ? video.duration : recording.durationMs / 1000);
  trim = fitted(await invoke<Trim | null>('load_trim', { id }).catch(() => null), count);
  seek(trim.start);
});
video.src = `${await invoke<string>('snapshot_protocol_url')}video/${id}`;
