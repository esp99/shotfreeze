---
id: TASK-39.4
title: Say why a scrolling capture ended and offer to go on when the place was lost
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-22T18:10:54Z'
updated_date: '2026-12-22T21:03:40Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-39.2
  - TASK-39.3
references:
  - src-tauri/src/scroll_capture.rs
parent_task_id: TASK-39
priority: medium
type: enhancement
ordinal: 52000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
All endings look the same. When the frames stop matching, the capture is saved cut off and only the terminal says so (scroll_capture.rs:339-343); the height limit (345) and the 400-step limit (298, 348) are silent too. If the first step already fails to match, the bar claims that the window did not scroll although it did, and the choice Scroll by hand then starts one notch below the last good frame. Failures are sent only to the library window (main.ts:266), which is normally hidden in the tray.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When the place is lost during automatic scrolling the bar says so and offers Scroll by hand, Save as is, and Cancel, keeping what was captured
- [x] #2 Scroll by hand after losing the place starts on content that fits the last good frame
- [ ] #3 The message that the window did not scroll appears only when the picture did not change
- [x] #4 When the height or step limit ends the capture, the bar says that the rest is not in the image, long enough to read it
- [x] #5 A failed scrolling capture shows its reason on screen when the library window is hidden
- [x] #6 Reaching the end of the content still saves without an extra click
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. SessionEnd gets Lost and LimitReached. scroll_automatically: NoOverlap at one notch first scrolls that notch back and waits until settled, then returns Lost, also on the first step. HeightLimitReached and the end of the MAX_STEPS loop return LimitReached. NoProgress only after two Unchanged with nothing scrolled.
2. ask_what_to_do_when_stuck takes the phase (Stuck or Lost); the choices are the same and Scroll by hand goes on with the same stitcher. For Lost, Esc saves what was captured instead of cancelling.
3. LimitReached: publish the phase and wait up to 4 s (UserWatcher::wait) before saving.
4. ScrollStatus gets an optional error text (drop Copy, clone instead). start: on Err publish Failed with a Close button and wait for it, at most 15 s, besides report_failure. If the bar itself could not open, show the library window so that its message is seen.
5. src/scroll-status.ts: texts and buttons for lost, limitReached, failed; tests.
6. Live: a test page whose content is replaced halfway gives Lost, a page over 30,000 px gives LimitReached.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Seen live 2026-12-22 on the new build: content replaced halfway gives Lost, Scroll by hand then went on without a gap (2761 px), Esc saved what was captured; a 38000 px page gave the limit message for 4 s and a 30000 px image; a simulated failure (SNAPSHOT_MANAGER_SCROLL_TEST_FAIL=1) showed its reason in the bar and closed.

2026-12-22: criteria 1, 2, 4, 5 and 6 checked live on commit 8d00d77. Criterion 3 open: replaced content correctly asks, but the 'did not scroll' message on a window that cannot scroll was not run live.
<!-- SECTION:NOTES:END -->
