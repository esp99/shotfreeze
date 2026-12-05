# Snapshot manager

## Product scope

- Build a local Windows desktop app for taking, organizing, and annotating screenshots.
- Capture starts from a global hotkey or the tray: freeze the screen, then select a region, a window, or a full monitor. Handle multiple monitors and mixed display scaling.
- Keep a library of previous captures that can be browsed, reopened, and edited later.
- The editor supports crop, arrows, lines, rectangles and ellipses, text and callouts, numbered steps, highlight, and blur or pixelate. Edits are non-destructive: keep the original capture and store annotations separately so they stay editable.
- Copy to clipboard and export to PNG from both the capture flow and the editor.
- Later phases, tracked in the backlog: scrolling capture, full-page browser capture through a Chrome extension, and video recording.
- Store captures and edits locally. The app works fully offline.

## Stack

- Tauri 2 desktop app. Rust handles capture, hotkeys, tray, storage, and file IO. The TypeScript and Vite front end handles the capture overlay and the editor canvas.
- Prefer Windows-native capture APIs (Windows Graphics Capture or GDI through a maintained crate) over browser-based capture.

## Working in this repository

- Keep application logic in readable Rust. Use descriptive names and explain unfamiliar Rust patterns where a comment would help the owner follow the code.
- Track work in Backlog.md (`backlog/`). Pick up tasks from the backlog, keep their status and acceptance criteria current, and add new tasks rather than expanding scope silently.
- Keep `.operator/` out of Git. Use it for local test captures and scratch output. Keep personal screenshots out of commits and shared artifacts.
- Keep Git local unless the owner asks to set up a remote.
- Keep a short handoff in the README while the project is small.
- Verify changes through the Windows app. When touching capture, check region, window, and full-screen capture on each monitor, including a scaled display. When touching the editor, check that annotations survive close and reopen and that exported PNGs match what the editor shows.

<!-- BACKLOG.MD GUIDELINES START -->
<!-- backlog.md-instructions-version: 1.57.4 -->
<CRITICAL_INSTRUCTION>

## Backlog.md Workflow

This project uses Backlog.md for task and project management.

**At the beginning of each conversation in this project, run `backlog instructions overview` before answering or taking action. Re-read it only if you have not read it yet in the current conversation.**

Use the overview to decide whether to search, read, create, or update Backlog tasks.

Before task lifecycle actions, read the matching detailed guide:
- `backlog instructions task-creation` before creating or splitting tasks
- `backlog instructions task-execution` before planning, changing status or assignee, adding a plan or implementation notes, or implementing task work
- `backlog instructions task-finalization` before checking acceptance criteria, writing final summaries, or moving tasks to terminal statuses

Use `backlog <command> --help` before running unfamiliar commands. Help shows options, fields, and examples.

Do not edit Backlog task, draft, document, decision, or milestone markdown files directly. Use the `backlog` CLI so metadata, relationships, and history stay consistent.

</CRITICAL_INSTRUCTION>
<!-- BACKLOG.MD GUIDELINES END -->
