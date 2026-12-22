---
id: TASK-39.2
title: Moving the mouse must not stall or cut short a scrolling capture
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T18:10:50Z'
updated_date: '2026-12-22T20:51:46Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_capture.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 50000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The pointer counts as parked only on one exact pixel, 4 px from the left edge of the bar (scroll_capture.rs:367, 397). A hand still resting on the mouse moves it, with these results. (1) The capture pauses and asks the user to point at the area. (2) Doing so leaves the pointer on the content, which brings back the hover highlight that made Explorer fail in TASK-16.4. (3) For a maximised window the bar lies inside the area, so a pointer moved along the bar counts as on the area; the wheel then goes to the bar, two steps see no change, and a cut-off image is saved as if the content had ended (scroll_capture.rs:366-368, 396-401, 321-324, 561-567). (4) While the wheel is sent the pointer is put back after 60 ms whatever the user did (403-406), so reaching for Stop is a fight.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Moving the mouse a little during a capture pauses it for at most about a second, after which it goes on without the user pointing anywhere
- [x] #2 Wheel input is never sent while the pointer is over the control bar, also when the bar lies inside the area (maximised window)
- [x] #3 While the pointer is over the bar's buttons the app does not move it, and Stop and Cancel work on the first click
- [x] #4 An Explorer folder is captured to its end after the pointer was moved onto the list halfway
- [x] #5 With the pointer outside the area and the bar the capture stays paused and the bar says how to go on
- [x] #6 After the capture the pointer is back where it was before, unless the user moved it
- [x] #7 Unit tests cover the decision for each pointer place: parked, bar text, bar buttons, area, elsewhere, and a bar inside the area
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. scroll_capture.rs, pure function pointer_place(pointer, parking, bar, region, scale) -> Parked | BarText | BarButtons | Region | Elsewhere. Test the bar before the region, since the bar can lie inside it. BarButtons is the right 140 logical px of the bar (Stop and Cancel measure about 131).
2. parking_spot: 40 logical px from the left edge instead of 4, so a small move stays on the bar.
3. wait_for_pointer_on_region becomes wait_until_free_to_scroll. Parked: go. BarText or Region: publish Paused, wait until the pointer has not moved for 500 ms, move it to the parking spot, wait HOVER_FADE_TIME if it came from the region, publish Scrolling, go. BarButtons and Elsewhere: stay Paused until that changes.
4. scroll_region: always visit the middle of the region for the wheel; drop the branch that sends the wheel where the pointer is. After WHEEL_DELIVERY_TIME go back to the parking spot only if the pointer is still exactly in the middle; otherwise the user moved it and step 3 decides.
5. scroll_automatically: take "before" again after a pause, because it may show a hover highlight. The stitcher only gets frames taken while parked, so its last frame stays clean.
6. run_session: remember the pointer position before the first move and put it back at the end (also after an error) if it is still parked.
7. src/scroll-status.ts, paused text: "Paused. Rest the mouse on the area or on this text to go on". Check that it fits with the size, else drop the size.
8. Unit tests for pointer_place; update the module comment and docs/user-guide.md.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Part A, 2026-12-22, old code, seen live: (1) pointer moved 10 px along the bar: paused until the pointer was on the area. (2) Maximised window: ended after two unchanged steps and saved 1932 of about 8750 px. (3) Pointer moved onto an Explorer list: 2546 px saved, rows missing inside; the gaps have their own cause, TASK-39.8.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
A hand on the mouse pauses the capture for 0.4 to 0.8 s instead of stopping it. Live round on commit 8d00d77, both monitors at 100% (docs/scrolling-test-plan.md): maximised window complete with the pointer along the bar, Stop 20 of 20, Cancel 3 of 3.
<!-- SECTION:FINAL_SUMMARY:END -->
