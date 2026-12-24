// A small window that says what failed. Rust (`notice.rs`) opens it and sends the messages
// with the `notice` event; Close removes them all.
import { invoke } from '@tauri-apps/api/core';
import { listen } from '@tauri-apps/api/event';

const list = document.querySelector<HTMLDivElement>('#messages')!;

function show(messages: string[]) {
  list.replaceChildren(
    ...messages.map((message) => {
      const line = document.createElement('p');
      line.textContent = message;
      return line;
    }),
  );
  list.scrollTop = list.scrollHeight; // the newest one is at the end
}

document.querySelector<HTMLButtonElement>('#close')!.addEventListener('click', () => invoke('close_notice'));
window.addEventListener('contextmenu', (event) => event.preventDefault());
await listen<string[]>('notice', (event) => show(event.payload));
show(await invoke<string[]>('notice_messages'));
