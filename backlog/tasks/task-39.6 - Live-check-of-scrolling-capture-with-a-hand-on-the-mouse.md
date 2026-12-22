---
id: TASK-39.6
title: Live check of scrolling capture with a hand on the mouse
status: In Progress
assignee: []
created_date: '2026-12-22T18:10:58Z'
updated_date: '2026-12-22T20:51:51Z'
labels:
  - capture
milestone: m-3
dependencies: []
documentation:
  - docs/scrolling-test-plan.md
parent_task_id: TASK-39
priority: high
type: task
ordinal: 54000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Earlier checks were driven by scripts with a still mouse, and the owner finds the feature difficult. docs/scrolling-test-plan.md lists what to run, which parts need the owner, and what to measure.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 The baseline part of the plan is run on the code before TASK-39.2 and each suspected fault is marked seen or not seen
- [ ] #2 The full plan is run after the fixes on both monitors, one of them scaled, with Explorer, Edge, Chrome, VS Code and a chat-style page
- [x] #3 Time per 1000 px, completeness and stop reaction are recorded for each app
- [ ] #4 The owner has done the hands-on part and said what is still difficult
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-22: parts A and B run on both monitors at 100%. Open: a scaled monitor (AC 2), part C with the owner (AC 4), A8.
<!-- SECTION:NOTES:END -->
