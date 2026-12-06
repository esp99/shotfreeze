---
id: TASK-16.3
title: Manual scrolling capture fallback
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:39Z'
updated_date: '2026-12-06T21:50:52Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-16.2
parent_task_id: TASK-16
priority: low
type: feature
ordinal: 37000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Some apps ignore synthetic wheel events (decision-1). In those, the user scrolls by hand while the app grabs frames and stitches them with the same stitcher.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 When automatic scrolling makes no progress, the session offers to continue with manual scrolling
- [x] #2 While the user scrolls, new content is appended and the progress control shows the height so far
- [x] #3 Done or Esc keeps what was captured and saves it like any capture
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. When automatic scrolling makes no progress, the bar switches to "did not scroll" with Scroll by hand / Save as is / Cancel instead of failing.
2. Manual mode in scroll_capture.rs: grab the region about every 100 ms and feed the same stitcher; the bar shows the height and warns when it lost the place (scrolled more than a screen between grabs: scroll back up a little).
3. Done or Esc ends and saves; clicks do not stop manual mode (the user may drag the scrollbar). Cancel discards.
4. Live test with an app that ignores the wheel (simulate by a region over non-scrolling content) and by scrolling with real wheel events while in manual mode.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented: NoProgress now shows a "did not scroll" bar (Scroll by hand / Save as is / Cancel; Esc = Cancel) instead of an error. Manual mode grabs every 100 ms into the same stitcher; NoOverlap shows "Too fast: scroll back up a little" until a frame fits again; Done/Esc keep, Cancel discards, clicks do not stop. Test aid: SNAPSHOT_MANAGER_SCROLL_TEST_NO_WHEEL=1 makes the app send no wheel input, to act like an app that ignores it. Bar widened to 560 logical px for three buttons.
Live checks (Notepad whole window, DISPLAY4 100%, wheel disabled, user scrolling simulated with 3-notch wheel events every 600 ms): bar offered the three choices; Scroll by hand -> 890x5542, the same size as the automatic run; a click during manual mode did not end it; Esc saved. A 20-notch jump showed "Too fast" and Esc still saved what was captured. Recovery by scrolling back was not demonstrated: the test script overshot, and the session was cut short because the owner needed the machine.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Manual fallback: when automatic scrolling makes no progress, the bar offers Scroll by hand, Save as is, or Cancel. While the user scrolls, the region is grabbed about ten times a second and stitched with the same stitcher; the bar shows the height and warns "Too fast" when the overlap is lost. Done or Esc saves like any capture. Verified live on Notepad with wheel input disabled through a test env var. Open: recovery after "Too fast" is untested live.
<!-- SECTION:FINAL_SUMMARY:END -->
