# Handoff

- Done: TASK-4 to TASK-14, TASK-16 (scrolling capture, all subtasks), TASK-19, TASK-20, TASK-22 to TASK-27, TASK-29 to TASK-35. Milestone m-1 (capture) and the editor tools in m-2 are verified live.
- Verified on Windows 11 in `tauri dev` with DISPLAY1 (left, at -1920,0) at 150% and DISPLAY4 (primary, at 0,0) at 100%: region, monitor, window and control captures on the scaled monitor match a GDI grab pixel for pixel; the all-monitors capture stitches correctly. The owner checked the overlay on the scaled monitor by eye (sharp; size label, handles and loupe line up).
- Editor checks ran through the DevTools protocol (`.operator\live-editor-*.mjs`, not committed): every tool drawn and edited, crop, close and reopen, Copy and Export. At 100% the editor, the clipboard image and the exported PNG are identical, also on the 150% monitor after fixing the canvas sizing there (the buffer had one row too many, so the browser blurred it slightly).
- Session 2026-12-07: TASK-16.4 verified scrolling capture on both monitors with Explorer, Edge, Chrome and VS Code. Explorer failed until the pointer stopped hovering the content: it now parks on the control bar between wheel steps (`scroll_region` in `scroll_capture.rs`). Release rebuilt with this.
  - Scroll test helpers: `.operator\scroll\scroll-run.mjs <x> <y> <w> <h>` (desktop px; capture_now + overlay_scroll_capture over CDP), `place-window.ps1` (run twice when a window changes monitor: the DPI change resizes it), `sheet.py` (contact sheet of a tall capture for checking continuity). Keep test windows clear of the taskbar and other windows.
- Owner checks for the next session:
  1. Restart the installed app from the new release exe.
  2. The new editor layout, callout outlines, and the default fill when switching fill on. Step and callout shadows when zoomed in (they now scale with the image) and editor smoothness on a large capture (the canvas now draws on the CPU).
  3. Scrolling capture by hand (S, then the pointer now jumps to the bar between steps). Known: window captures show bits of the scrollbar.
- Testing next to the installed app (it was running all session and must not be quit): set `SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1` (skips single-instance and the hotkey pop-up), `WEBVIEW2_USER_DATA_FOLDER=<own folder under .operator>` (else WebView2 fails with 0x8007139F), and `SNAPSHOT_MANAGER_LIBRARY`. Print Screen stays with the installed app: start captures with `invoke('capture_now')` over CDP. settings.json is shared: restore what tests change. Agents share `.operator\live-app.lock` (mkdir) so one live app runs at a time. In Git Bash put `$HOME/.cargo/bin` on PATH.
- Session 2026-12-15 (run unattended, sub-agents in worktrees, all merged):
  - TASK-25 multi-select and nudging, TASK-22 edited thumbnails, TASK-20 capture options panel with delay: Done, checked live over CDP. Owner to review the behaviour choices in their final summaries (Select-drag on empty canvas now draws a marquee instead of panning; hotkey during a countdown captures at once; Esc does not cancel a countdown).
  - TASK-21 cross-monitor region: merged, left In Progress. Both monitors were at 100% that day (not 150%), so AC #2 needs `capture-test.ps1` across the seam with DISPLAY1 at 150%.
  - TASK-17 Chrome extension: decision-3 (proposed), prototype in `prototypes/chrome-full-page`, follow-ups TASK-36 to TASK-38 and DRAFT-3. Waits for the owner's answers in its notes.
- Session 2026-12-22: scrolling capture (TASK-39) reworked and checked live on both monitors at 100% with Explorer, Edge, Chrome and VS Code. Findings and results are in `docs/scrolling-test-plan.md`.
  - Done in code: 39.1 to 39.4 (hand on the mouse, scrolling by hand, reasons for ending) and 39.8 to 39.11 (numbered lists, late pictures, inner scroll areas, still panels). Open: 39.4 criterion 3 (the "did not scroll" message was not seen live), part C with the owner, a scaled monitor, the time from Stop to the open editor for a tall image, and 39.5 and 39.7, which wait for the owner's answers.
  - No release build was made; the installed app is still the one of 2026-12-07. Quit it from the tray, run `npm.cmd run tauri build`, and start `src-tauri\target\release\snapshot-manager.exe`.
  - The harness is in `.operator\scroll\live` (see its README): it reads a hidden row number back from the saved image, so gaps and repeats show without looking.
  - Building with `cargo --config 'profile.dev.package.snapshot-manager.opt-level=1' build` keeps matching as fast as in a release; without it the stitcher is about 20 times slower. Copy the exe elsewhere to test while the next build runs.
- Session 2026-12-24, video recording (TASK-18), on the local branch `video-recording`, not merged: engine, library, recording controls, viewer with trimming and export, and the user guide are built and committed. Unit tests pass (111 Rust, 159 front end). What was checked and what is open is in the notes of TASK-18.1 to 18.5. The requirements are agreed (TASK-18 is Done).
  - Test scripts: `.operator\video` (see its README.txt). Display scaling is 100% on both monitors; the recommended value for DISPLAY1 is 125%.
- Next: the steps in "Continue video recording" below. TASK-17 still waits for the owner's answers.
- TASK-35 (2026-12-07): the editor and export canvases draw on the CPU (`willReadFrequently`), because the GPU canvas antialiased and blurred differently; editor, Copy and Export are now identical at 100% on both monitors. Step and callout shadows now scale with zoom. Helpers: `.operator\shadow-compare.mjs`, `copy-compare.mjs`, `crop-hint-check.mjs`.
- Other helpers in `.operator\` (not committed): `set-after-capture.ps1` (changes the Settings option through UI Automation), `tray-quit.ps1` (Quit from the tray menu), `open-capture.mjs`, `type-unfinished.mjs`, `live-undo-zoom.mjs`, `proto-shots.mjs` (prototype screenshots in headless Edge), `scroll\` (TASK-15 test content).
- `src-tauri\target\release\snapshot-manager.exe` is only as current as the last `npm.cmd run tauri build`; use `tauri dev` to test current code.
- `scripts\capture-test.ps1` checks one capture end to end and prints PASS or CHECK. It presses Print Screen, makes the selection with simulated input, and compares the saved PNG with a GDI grab. On CHECK it says where the differences are and saves the reference image to `.operator\`.
  - Modes: `-Mode Region` (default; drag between physical pixel corners, for example `-Left -1700 -Top 300 -Right -1101 -Bottom 700`), `-Mode Monitor -Left x -Top y` (F), `-Mode All` (A), and `-Mode Window -Left x -Top y [-Control]` (click the window, or with Ctrl the control, at that point).
  - It needs the app running with Print Screen as the hotkey. Its captures go into the library in use, so point `SNAPSHOT_MANAGER_LIBRARY` at a test folder or delete them afterwards.
  - Live screen content, such as a terminal's spinner or the clock, shows up as small differences.
  - GDI+ `CopyFromScreen` (the reference) reads the colour RGB(13,11,12) as transparent black; the script counts that case as matching.
- Testing tips:
  - A simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey. `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts.
  - The tray icon sits in the hidden-icons area; UI Automation finds it by the name "Snapshot Manager". Starting the exe a second time brings the main window forward.
  - Scripts that read window positions must set per-monitor DPI awareness to get physical pixels.
  - The export Save dialog is a child of the editor window in UI Automation, and its File name box was not found by name or id. WScript `SendKeys` (Alt+N, type the path, Enter) reaches it but dropped characters from a long path; use a short path or ask the owner to save.
  - To drive the web pages without moving the mouse, start the app with `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` and use the DevTools protocol (the TASK-9 checks did this). `window.__TAURI_INTERNALS__.invoke('open_capture', { id })` from the main page opens an editor. Close windows with `WM_CLOSE`, as the title bar does; the page itself may not close its window.
- In `tauri dev`, the first page loads after Vite starts are slow, by several seconds. The first capture then takes that long to show its overlay, and the main window can stay blank meanwhile. The release build doesn't do this.
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app.

## Continue video recording

Paste this into a new session:

```text
Continue the video recording work (TASK-18.1 to 18.5) in the project folder, on the local branch
video-recording. Read docs/handoff.md, the notes of TASK-18.1 to 18.5, and .operator/video/README.txt first.

Left to do:
1. Small fix: write why a recording ended early, and sound problems, to the log (record_session.rs).
2. Click through what is still open: Record video in the tray menu; Show in folder and Delete on a recording's card;
   Show in folder in the viewer.
3. In the app: sound device lost during a recording (audio-dev.ps1), and writing that fails like a full disk
   (lockfile.py is untested). Correct the user guide if a full disk behaves differently from what it says.
4. Set DISPLAY1 to 150% (scale.py), check the engine and the app there (area, window, whole monitor, bar and outline),
   and set it back to 100%. TASK-21 criterion 2 needs the same scaling: scripts/capture-test.ps1 across both monitors.
5. Long recording with sound, at least 30 minutes, overnight if I say so (long.mjs). The first one was stopped by
   accident. Check sync at the end (100 ms), CPU, memory, and file size, about 1.2 GB per hour for the test page.
6. Build the release (npm.cmd run tauri build), check that a recording plays in it (the release has a stricter content
   policy than the dev server), start it, then update the tasks and the handoff.

I approved on 24 December: working through all of TASK-18.1 to 18.5, commits on the video-recording branch (no push),
changing DISPLAY1 to 150% and back, turning the sound output off briefly, and building and starting the release.
Ask me before you use the mouse, screen or sound: other sessions may be using the computer.
```

For the owner to look at: the red outline and the bar during a recording, the viewer, and whether to merge `video-recording` into `main`.
