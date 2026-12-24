# Live test plan: scrolling capture (TASK-39.6)

The `TASK-n` numbers are older tasks, kept under the Git tag `backlog-archive`. Open work is in GitHub Issues.

Run part A before the Rust changes of TASK-39.2 to 39.5 (does the suspected fault really happen?), and all parts after them.

**Status 2026-12-22:** parts A and B were run with both monitors at 100%; results are at the end. A8 followed on 2026-12-24, on a monitor at 150%. Open: part C with the owner, and the full list of apps at 150%.

## Before starting

- The screen must be on and unlocked, and nobody may use the mouse or keyboard in parts A and B: the tests move the pointer, scroll and open windows.
- One monitor at 150%, the other at 100%. TASK-21 needs the same setting, so check that too.
- Free memory first (close large apps). Limit the compiler with `CARGO_BUILD_JOBS=2`.
- Only when a release build is made: the owner quits the installed app from its tray menu first, because Windows does not let a running exe be replaced.

```bash
# Git Bash, in the project folder
export PATH=$HOME/.cargo/bin:$PATH CARGO_BUILD_JOBS=2
cargo test --manifest-path src-tauri/Cargo.toml
# The app next to the installed one, with its own library and browser data
export SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1
export SNAPSHOT_MANAGER_LIBRARY="$(cygpath -w "$PWD/.operator/scroll-test-library")"
export WEBVIEW2_USER_DATA_FOLDER="$(cygpath -w "$PWD/.operator/scroll-test-webview")"
export WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS=--remote-debugging-port=9222
npm.cmd run tauri dev
# Only for part C
npm.cmd run tauri build
```

Start captures with `invoke('capture_now')` over the DevTools port. `.operator\README.md`, if it exists, lists the helper scripts. The terminal prints one line per scroll step.

## What to capture

| App | Content | Watch for |
| --- | --- | --- |
| Explorer | A folder with 300 or more items | Hover highlight, tooltip |
| Edge | Long page with a sticky header | Header once |
| Chrome | Same page, plus one with images that load late | Gaps, early end |
| VS Code | File with 500 or more lines, some very short | Side panel, short lines taken for "no change" |
| Chat-style page (local HTML) | Opens at its end; messages of different lengths, a code block that scrolls by itself under the middle, a blinking caret, a fixed input box | Only the last part captured, wheel caught by the code block, slow steps |

Each on both monitors: a dragged area, and a click on the maximised window (the bar then lies inside the area).

## A. Suspected faults, with a scripted pointer (the owner away)

Mark each as seen or not seen.

1. Move the pointer 10 px along the bar after two steps, area not maximised. Expected now: the capture pauses until the pointer is on the area.
2. The same on a maximised window. Expected now: it ends after about two steps and saves a cut-off image.
3. Explorer: move the pointer onto the list halfway. Expected now: matching fails and the image is cut off.
4. By hand (`SNAPSHOT_MANAGER_SCROLL_TEST_NO_WHEEL=1`): scroll one notch up. Expected now: "Lost the place" although nothing was too fast. Then overshoot upwards and come back down.
5. A page whose content is replaced halfway, and one over 30,000 px. Expected now: a cut-off image without a word.
6. Click a link in the area, then press Esc with a dialog open in the page. Expected since issue #2: the click does not end the capture, and Esc ends it without closing the dialog.
7. Press Stop at once and while a step is running, ten times each. Every click must count.
8. With "Scroll inactive windows when hovering over them" off in Windows Settings (put it back afterwards): does the content scroll at all?

## B. Normal captures with a still mouse (the owner away)

Every app and area in the table. Record:

- complete or not: last line present, no gap, no repeated rows, header and footer once;
- seconds from the click to the saved image, per 1000 px of image height;
- number of steps and how long each took, and whether steps reach the 2 s limit (moving content never counts as settled);
- seconds from pressing Stop to the editor opening, for a tall image.

TASK-16.4 measured 25 to 37 s per capture. About 20 captures therefore take 10 to 15 minutes of capturing, plus setting up the windows.

## C. With the owner's hands (about 15 minutes)

First let the owner do it without help, and note where they hesitate:

1. Capture a long web page, a chat from its beginning, and an Explorer folder.
2. Keep the hand on the mouse as usual. How often does it pause? Is it clear why and what to do?
3. Reach for Stop halfway; reach for Cancel halfway.
4. Scroll by hand, too fast on purpose, and find the way back.
5. Say what is still difficult, and whether borrowing the pointer is acceptable (else TASK-39.7).

## Results of 2026-12-22

Part A on the old code, then again on the new code:

| Check | Old code | New code |
| --- | --- | --- |
| 1. Pointer moved along the bar | Seen: paused until the pointer was on the area | Goes on by itself after 0.4 to 0.8 s |
| 2. The same, maximised window | Seen: cut off at 1932 px, saved without a word | Goes on and captures the whole page |
| 3. Pointer onto the Explorer list | Seen, worse than expected: rows missing inside the image | Every item once |
| 4. By hand: one notch up, overshoot | Seen: "Lost the place" in both | Names the direction and continues without a gap |
| 5. Content replaced; over 30,000 px | Seen: cut off without a word | Says so; the first also offers to go on by hand |
| 6. Click on a link; Esc | Click: seen. Esc: not seen, because the bar has the keyboard focus | Changed on 2026-12-24 (issue #2), see below |
| 7. Stop at once and during a step | 6 of 6 | 20 of 20, saved within about 0.3 s |
| 8. Windows setting off | Not run | The window in front scrolls as usual. Another window does not; the bar says "Could not scroll this" and offers to go on by hand |

Part B on commit 8d00d77, optimised development build. Every image ran from the starting position to the end, checked by row numbers in the test pages, by counting the 320 files, and by the line numbers in VS Code:

| App and content | Left monitor | Right monitor | Seconds per 1000 px |
| --- | --- | --- | --- |
| Explorer, 320 numbered files | Area 6620 px, maximised 6904 px | Maximised 6904 px | 2.3 |
| VS Code, 560 lines | Area 10725 px, maximised 11032 px | Maximised 11032 px | 1.5 to 1.7 |
| Edge, long page | Maximised 6687 px | Area 8754 px | 1.7 to 2.6 |
| Edge, chat with code blocks | Area 8608 px | Maximised 7355 px | 2.5 to 3.7 |
| Edge, 30 late pictures | Area 10916 px | Maximised 10323 px | 2.7 to 3.0 |
| Chrome, long page | Area 8754 px | Maximised 6687 px | 1.6 to 2.7 |
| Chrome, chat | Maximised 7355 px | | 3.4 |
| Chrome, 30 late pictures | | Area 10916 px | 3.0 |

Found in addition, and fixed: numbered files stitched with rows missing, even with a still mouse (TASK-39.8), pictures that load late (39.9), a code block in a chat catching the wheel (39.10), and panels that stand still beside the content (39.11).

Issue #2, checked on 2026-12-24 with a page in Edge that writes down what it receives: a click no longer ends the capture; Esc ends it and its key press does not reach the page, also when held down, after a failure, while scrolling by hand, and when the capture hotkey is changed meanwhile; afterwards Esc reaches the page again. The page keeps the keyboard focus, also when Stop is pressed. Only the release of Esc still arrives there. A blinking caret in the captured page changes neither the image nor the time.

A page that cannot scroll, checked on 2026-12-24 at 150%: the bar says "Could not scroll this. Scroll it yourself?" after about 4 seconds and saves nothing by itself.

Known limits: a panel beside the content is repeated in the image beside every added part. Moving content such as a video can still make the capture lose its place; the bar then says so.
