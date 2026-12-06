---
id: TASK-16.3
title: Manual scrolling capture fallback
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:39Z'
updated_date: '2026-12-06T20:39:48Z'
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
- [ ] #1 When automatic scrolling makes no progress, the session offers to continue with manual scrolling
- [ ] #2 While the user scrolls, new content is appended and the progress control shows the height so far
- [ ] #3 Done or Esc keeps what was captured and saves it like any capture
<!-- AC:END -->
