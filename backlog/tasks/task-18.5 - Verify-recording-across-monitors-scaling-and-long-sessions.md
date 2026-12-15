---
id: TASK-18.5
title: Verify recording across monitors, scaling and long sessions
status: To Do
assignee: []
created_date: '2026-12-15T00:00:23Z'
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
