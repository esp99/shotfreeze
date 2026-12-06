---
id: TASK-16.4
title: Verify scrolling capture across apps and a scaled monitor
status: In Progress
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:40Z'
updated_date: '2026-12-06T21:51:12Z'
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
- [ ] #1 Scrolling capture is checked on the 150% and the 100% monitor
- [ ] #2 Results are recorded for Explorer, Edge, Chrome and VS Code, with any app that needs the manual fallback named in the user guide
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
<!-- SECTION:NOTES:END -->
