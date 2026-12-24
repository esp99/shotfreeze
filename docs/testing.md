# Testing the app

Unit tests: `npm.cmd test` and, in `src-tauri`, `cargo test`. Everything else is checked in the running app.

## A test copy next to the installed app

Never quit an app you did not start. Set these before starting your copy:

- `SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1` skips the single-instance check and the hotkey pop-up.
- `SNAPSHOT_MANAGER_LIBRARY=<folder under .operator>` uses a test library.
- `WEBVIEW2_USER_DATA_FOLDER=<own folder under .operator>`; without it WebView2 fails with 0x8007139F.
- `WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222` opens the pages to the DevTools protocol (CDP).

Then:

- Print Screen stays with the installed app. Start captures with `invoke('capture_now')` over CDP.
- `settings.json` is shared with the installed app: back it up and restore what tests change.
- One live app at a time: take the lock with `mkdir .operator\live-app.lock` and remove it afterwards.
- In Git Bash, put `$HOME/.cargo/bin` on PATH.
- `.operator\README.md`, if it exists, lists the helper scripts on this computer.

## Driving the app

- `window.__TAURI_INTERNALS__.invoke('open_capture', { id })` from the main page opens an editor.
- Close windows with `WM_CLOSE`, as the title bar does; apart from editors (Esc), a page may not close its own window.
- A simulated key press (`keybd_event` from PowerShell) reaches the app's hotkey. `RegisterHotKey` called from a sandboxed shell may not see the app's registrations, so don't use it to probe for conflicts.
- The tray icon sits in the hidden-icons area; UI Automation finds it by the name "Shotfreeze". Starting the exe a second time brings the main window forward.
- Scripts that read window positions must set per-monitor DPI awareness to get physical pixels.
- The export Save dialog is a child of the editor window in UI Automation, and its File name box was not found by name or id. WScript `SendKeys` (Alt+N, type the path, Enter) reaches it but dropped characters from a long path; use a short path or ask the owner to save. Window messages are more reliable: set the text of the dialog's `Edit` field, then send it the command of its Save button. The question about replacing a file needs `BM_CLICK` on its Yes button.

## Making a capture fail

- `SNAPSHOT_MANAGER_TEST_CRASH=<place>` crashes the code once at that place: `freeze`, `overlay`, `full-screen`, `save`, `scroll`, or `record`.
- `SNAPSHOT_MANAGER_SCROLL_TEST_FAIL=1` acts as if the screen cannot be read, and `SNAPSHOT_MANAGER_SCROLL_TEST_NO_WHEEL=1` as if the window does not scroll.
- `SNAPSHOT_MANAGER_TEST_NO_MICROPHONE=1` acts as if there is no microphone.
- A library that cannot be written to: `icacls <folder> /deny "<user>:(OI)(CI)(WD,AD)"`, and `/remove:d "<user>"` afterwards.
- With **Copy** as the after-capture action a test capture replaces the owner's clipboard. Choose **Only save** (`set_after_capture` with `save`) first.

## Checking a capture: `scripts\capture-test.ps1`

It checks one capture end to end and prints PASS or CHECK. It presses Print Screen, makes the selection with simulated input, and compares the saved PNG with a GDI grab. On CHECK it says where the differences are and saves the reference image to `.operator\`.

- Modes: `-Mode Region` (default; drag between physical pixel corners, for example `-Left -1700 -Top 300 -Right -1101 -Bottom 700`), `-Mode Monitor -Left x -Top y` (F), `-Mode All` (A), and `-Mode Window -Left x -Top y [-Control]` (click the window, or with Ctrl the control, at that point).
- It needs the app running with Print Screen as the hotkey. Its captures go into the library in use, so point `SNAPSHOT_MANAGER_LIBRARY` at a test folder or delete them afterwards.
- Live screen content, such as a terminal's spinner or the clock, shows up as small differences.
- GDI+ `CopyFromScreen` (the reference) reads the colour RGB(13,11,12) as transparent black; the script counts that case as matching.

## Not checked yet

- A disk that is really full during a recording; it was only simulated.
- Open checks of scrolling capture are in issue #1.

## Traps

- In `tauri dev`, the first page loads after Vite starts are slow, by several seconds. The first capture then takes that long to show its overlay, and the main window can stay blank meanwhile. The release build doesn't do this.
- The Print Screen conflict is checked only when the app starts or the hotkey is changed. After changing the Windows setting, restart the app.
- `cargo --config 'profile.dev.package.shotfreeze.opt-level=1' build` makes image matching as fast as in a release; without it the stitcher is about 20 times slower.
- The release has no log file: messages show only when it is started from a terminal.
- The editor and export canvases draw on the CPU (`willReadFrequently`) on purpose: the GPU canvas blurred differently, so exports did not match the editor.
