---
id: TASK-39.6
title: Live check of scrolling capture with a hand on the mouse
status: To Do
assignee: []
created_date: '2026-12-22T18:10:58Z'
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
- [ ] #1 The baseline part of the plan is run on the code before TASK-39.2 and each suspected fault is marked seen or not seen
- [ ] #2 The full plan is run after the fixes on both monitors, one of them scaled, with Explorer, Edge, Chrome, VS Code and a chat-style page
- [ ] #3 Time per 1000 px, completeness and stop reaction are recorded for each app
- [ ] #4 The owner has done the hands-on part and said what is still difficult
<!-- AC:END -->
