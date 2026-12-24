# Product scope and stack

## Product scope

- Build a local Windows desktop app for taking, organizing, and annotating screenshots.
- Capture starts from a global hotkey or the tray: freeze the screen, then select a region, a window, or a full monitor. Handle multiple monitors and mixed display scaling.
- Keep a library of previous captures that can be browsed, reopened, and edited later.
- The editor supports crop, arrows, lines, rectangles and ellipses, text and callouts, numbered steps, highlight, and blur or pixelate. Edits are non-destructive: keep the original capture and store annotations separately so they stay editable.
- Copy to clipboard and export to PNG from both the capture flow and the editor.
- Later phases, tracked in GitHub Issues: scrolling capture and video recording of one monitor, with computer sound, microphone, trimming, and GIF export (both built), and full-page browser capture through a Chrome extension.
- Store captures and edits locally. The app works fully offline.

## Stack

- Tauri 2 desktop app. Rust handles capture, hotkeys, tray, storage, and file IO. The TypeScript and Vite front end handles the capture overlay and the editor canvas.
- Prefer Windows-native capture APIs (Windows Graphics Capture or GDI through a maintained crate) over browser-based capture.
