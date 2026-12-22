---
id: TASK-39.3
title: 'Scrolling by hand: say which way to scroll and recover after losing the place'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T18:10:52Z'
updated_date: '2026-12-22T20:51:47Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src-tauri/src/scroll_stitch.rs
  - src-tauri/src/scroll_capture.rs
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 51000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The stitcher only looks for content that moved up (scroll_stitch.rs:312, shifts from 1). When the user scrolls up, even one notch, or overshoots while going back, the frame fits nowhere and counts as scrolled too fast (scroll_capture.rs:272-275). The only way out is then down, which nothing says. This probably explains why recovery could not be shown in TASK-16.3, where the test script overshot.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Scrolling up a little during a capture by hand is not reported as too fast, and scrolling down again goes on without a gap or repeated rows
- [x] #2 When the place is lost the bar says whether to scroll up or down whenever the frame overlaps captured content, and otherwise to go back to the last part captured
- [x] #3 Going back past the captured end and then down again continues the image without a gap or repeated rows
- [x] #4 Unit tests on made-up frames cover a frame above the last one, overshoot and recovery, and a jump too far down
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. scroll_stitch.rs: new FrameOutcome::MovedUp { shift }. In add_frame, when find_scroll(latest, current) finds nothing, try find_scroll(current, latest) with the roles swapped. On a match return MovedUp and leave the image and the last frame alone. The normal direction is tried first, so repeating content behaves as today and the extra cost falls only on frames that did not fit.
2. scroll_by_hand: remember the last known side. MovedUp -> Above. NoOverlap after MovedUp -> still Above. NoOverlap straight after a good frame -> Below. Appended or Unchanged -> found again. Make this a small pure function with tests.
3. Phases: keep manualLost for Below ("Too fast: scroll back up a little") and add manualAbove ("Scroll down to go on"). Mirror both in src/scroll-status.ts. If the frame has fitted nowhere for 5 s, use the neutral text that is there now.
4. scroll_automatically must handle MovedUp too: go on with one notch down.
5. Stitcher tests: one notch up and down again, overshoot by half a band and recovery, a jump down by more than a band, sticky header in each case. Compare the finished image with the made-up source row by row.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Part A, 2026-12-22, old code, seen live: one notch up gives Lost the place; after overshooting upwards the bar keeps saying so while the user scrolls down, until the last frame fits again.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
By hand, the bar names the right direction and the image goes on without a gap or repeat after scrolling up, too fast, and waiting. Checked live on commit 8d00d77.
<!-- SECTION:FINAL_SUMMARY:END -->
