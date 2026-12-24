---
id: TASK-18.5
title: Verify recording across monitors, scaling and long sessions
status: To Do
assignee: []
created_date: '2026-12-15T00:00:23Z'
updated_date: '2026-12-24T00:08:44Z'
labels:
  - video
milestone: m-5
dependencies:
  - TASK-18.3
  - TASK-18.4
parent_task_id: TASK-18
priority: low
type: task
ordinal: 44000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Recording touches capture, so AGENTS.md asks for checks on each monitor including the scaled one. Long recordings and crashes are where encoders and timing usually fail, and they are not covered by the per-feature checks.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Region, window and full-monitor recordings on DISPLAY1 (150%) and DISPLAY4 (100%) match the selected area; the recording bar and outline never appear in the video
- [ ] #2 A 30-minute recording with sound stays in sync (within 100 ms at the end), and CPU, memory and file size are recorded in the task notes
- [ ] #3 Killing the app mid-recording leaves a playable file in the library; full-disk and unplugged-audio-device cases fail cleanly
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-24: at 100% area, window and both full monitors are clean (no outline or bar). Killing the app left a 5.1 s recording that plays. Without a sound device the engine refuses clearly, and losing it mid-recording continues in silence (checked on the engine, not in the app).
Long recording: not done. A first run was stopped by accident by the owner after 278 s (no late or dropped frames, 110 MB memory, about 7% of one core, 88 MB). The owner agreed to repeat it overnight: .operator/video/long.mjs.
Open: everything at 150%; the long run; a full disk; the unplugged sound device in the app.
<!-- SECTION:NOTES:END -->
