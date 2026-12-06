---
id: TASK-15
title: 'Spike: choose a scrolling capture approach'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:36Z'
updated_date: '2026-12-06T20:39:50Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-7
priority: medium
type: spike
ordinal: 15000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Content taller than the screen (long lists, dropdowns, documents) needs a capture that scrolls and stitches. Approaches differ in reliability: automatic scroll by sending wheel events, manual scrolling while frames are grabbed, and image-overlap stitching. Some apps ignore synthetic scrolling.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A short written comparison of approaches is saved as a Backlog decision
- [x] #2 A prototype stitches a scrolling list in at least two different apps
- [x] #3 Follow-up implementation tasks are created
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Prototype as a cargo example (src-tauri/examples/scroll_stitch.rs, not wired into the app): grab a region, send wheel steps to the window under it, find the scroll offset between frames by matching pixel rows, keep fixed header/footer rows once, stop when frames stop changing.
2. Try it on at least two apps (Notepad, Edge with a long page; Explorer if time allows) and note what works.
3. Write the comparison of approaches as a Backlog decision.
4. Propose follow-up implementation tasks (create after owner approval, per the finalization guide).
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Decision recorded as decision-1. Prototype: src-tauri/examples/scroll_stitch.rs (cargo run --example scroll_stitch -- <left> <top> <w> <h> <out.png> [notches] [max_frames]); added windows features KeyboardAndMouse + HiDpi.
Results (100% monitor): Notepad 300 lines, 5 notches/step -> 760x5407, seams continuous (18 px per line throughout), 11.6 s. Edge local page with sticky header, 2 notches/step -> 860x6714, continuous (33 px per item), header kept once, 20 s. Edge at 5 notches scrolled 500 of 510 rows -> overlap too small, stopped: the step must adapt.
Known gaps: fixed rows are taken from the first matched step only; no tolerance for carets/animation; not tried on scaled monitors, Explorer, or apps that ignore synthetic wheel.
Proposed follow-ups (waiting for owner approval before creating, AC #3):
1. Stitcher module (pure Rust, unit-tested with synthetic frames): row matching with small tolerance, fixed header/footer, height limit.
2. Scrolling capture session: start from the overlay (region or window), adaptive wheel step, settle detection, Stop/Esc keeps what was captured, saves through the library and the after-capture action (covers TASK-16 AC1-3).
3. Manual-scroll fallback mode using the same stitcher.
4. Verify on a scaled monitor and on Explorer, Edge, Chrome, VS Code.

Owner approved the follow-ups on 2026-12-06; created as TASK-16.1 to TASK-16.4.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
decision-1 picks automatic wheel scrolling with overlap stitching and a manual fallback. Prototype src-tauri/examples/scroll_stitch.rs stitched Notepad and Edge (sticky header kept once). Follow-ups: TASK-16.1 to TASK-16.4.
<!-- SECTION:FINAL_SUMMARY:END -->
