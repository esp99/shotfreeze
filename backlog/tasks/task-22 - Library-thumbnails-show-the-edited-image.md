---
id: TASK-22
title: Library thumbnails show the edited image
status: In Progress
assignee: []
created_date: '2026-12-05T10:57:13Z'
updated_date: '2026-12-15T00:01:15Z'
labels:
  - library
milestone: m-2
dependencies:
  - TASK-9
priority: low
type: feature
ordinal: 22000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Thumbnails are made from original.png when a capture is saved, so a capture annotated in the editor still looks unedited in the library. That makes edited captures harder to recognise. The owner accepts this for the first version. Rendering the flattened image is shared with export (TASK-14).
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 After edits are saved, the library thumbnail shows the annotations without restarting the app
- [ ] #2 original.png and edits.json are not modified by thumbnail updates
- [ ] #3 Removing all edits brings the thumbnail back to the original
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->
