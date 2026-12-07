---
id: TASK-16.4
title: Verify scrolling capture across apps and a scaled monitor
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:40Z'
updated_date: '2026-12-07T17:39:52Z'
labels:
  - capture
milestone: m-3
dependencies:
  - TASK-16.2
parent_task_id: TASK-16
priority: low
type: task
ordinal: 38000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
decision-1 tested the prototype only on the 100% monitor with Notepad and Edge. The feature must hold on the owner's 150% monitor and in other common apps.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Scrolling capture is checked on the 150% and the 100% monitor
- [x] #2 Results are recorded for Explorer, Edge, Chrome and VS Code, with any app that needs the manual fallback named in the user guide
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Start the dev build with SNAPSHOT_MANAGER_ALLOW_SECOND_INSTANCE=1, its own WEBVIEW2_USER_DATA_FOLDER, a test library and the CDP port; start captures with capture_now through CDP (the hotkey belongs to the installed app).
2. For each app (Explorer long folder, Edge, Chrome, VS Code long file): whole-window and dragged-area scrolling capture on DISPLAY4 (100%) and DISPLAY1 (150%); check continuity, sticky headers once, end detection, time.
3. Name any app that needs the manual fallback in docs/user-guide.md.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Partial (2026-12-06, agent session): on DISPLAY4 (100%) Notepad and Edge pass (see TASK-16.2 notes). Not yet run: DISPLAY1 (150%), Explorer, Chrome, VS Code. Stopped because the owner needed the machine. Helpers in the agent worktree's .operator/ (not committed): scroll-run.mjs (capture_now + overlay_scroll_capture with a desktop rect), scroll-ui.mjs (S + click or drag in the primary overlay; STOP=esc:ms | button:Label:ms | realclick:Label:ms), manual-test.mjs, pause-check.mjs, raise.ps1, wheel-test.ps1. For DISPLAY1 the overlay drivers need CSS coordinates (physical / 1.5).

2026-12-07: dev build beside the installed app, captures started over CDP (scroll-run.mjs, area in desktop px). DISPLAY1 150%: Chrome area + whole window, Edge area, VS Code (long.txt) all continuous, header once, 25-37 s. Explorer (C:\Windows list) FAILED first: the pointer sat in the middle of the area, Explorer highlighted the hovered row (and showed a tooltip), the fixed highlight broke the 95% overlap match -> NoOverlap on the first notch, nothing saved. Fix in scroll_capture.rs: pointer parks on the control bar (excluded from capture) and only visits the area centre to send each wheel step (scroll_region, parking_spot); a pointer the user puts on the area is left alone; the parking spot counts as on-region for the pause logic. After the fix: Explorer 150% passes; DISPLAY4 100%: VS Code, Explorer, Chrome, Edge pass. No tested app needs the manual fallback. cargo test 41 ok. Test layouts that overlapped the taskbar or another window gave false results; keep test windows clear of both.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Scrolling capture verified on the 150% and 100% monitors with Explorer, Edge, Chrome and VS Code (Notepad earlier). Explorer failed until the pointer was moved off the content between wheel steps (it now parks on the control bar), because its hover highlight broke frame matching. No app needs the manual fallback; the user guide says so and describes the parking. Open: recovery after 'Too fast' in manual mode is still not seen live.
<!-- SECTION:FINAL_SUMMARY:END -->
