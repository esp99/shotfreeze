---
id: TASK-3
title: Store captures and metadata locally
status: To Do
assignee: []
created_date: '2026-12-05T07:48:02Z'
labels:
  - storage
milestone: m-0
dependencies:
  - TASK-1
priority: high
type: feature
ordinal: 3000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Every capture has to be findable later and re-editable, so the untouched original must be kept alongside metadata and the separately stored edits.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 Each capture saves the original image as a lossless PNG in a local library folder
- [ ] #2 Metadata (time, size, source monitor or window title) is persisted and survives restart
- [ ] #3 Edits are stored separately from the original so the original is never overwritten
- [ ] #4 Deleting a capture removes its image, edits, and metadata
<!-- AC:END -->
