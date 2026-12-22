---
id: TASK-39
title: Make scrolling capture easier to use
status: To Do
assignee: []
created_date: '2026-12-22T18:09:39Z'
labels:
  - capture
milestone: m-3
dependencies: []
documentation:
  - docs/scrolling-test-plan.md
priority: high
type: feature
ordinal: 48000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The owner reports (2026-12-22): "we have a problem when I am taking rolling screenshots, it is a bit difficult." No detail was given. A read of the whole flow found faults that only show with a hand on the mouse; the checks in TASK-16.2 to 16.4 were driven by scripts and never moved it. The subtasks fix those faults first and add no options. Findings with file and line are in the subtasks; the live test plan is docs/scrolling-test-plan.md.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The owner captures a long page, a chat and an Explorer folder by hand without help and says it is no longer difficult
- [ ] #2 No scrolling capture ends with missing content without the app saying so
<!-- AC:END -->
