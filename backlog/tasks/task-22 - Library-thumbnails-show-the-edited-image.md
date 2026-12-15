---
id: TASK-22
title: Library thumbnails show the edited image
status: Done
assignee: []
created_date: '2026-12-05T10:57:13Z'
updated_date: '2026-12-15T00:11:40Z'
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
- [x] #1 After edits are saved, the library thumbnail shows the annotations without restarting the app
- [x] #2 original.png and edits.json are not modified by thumbnail updates
- [x] #3 Removing all edits brings the thumbnail back to the original
<!-- AC:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
2026-12-15: delegated to a sub-agent in its own worktree; parent reviews and merges.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
After an edit save, the library window redraws the thumbnail with annotations and crop in a web worker (about 1 s after the last save) and Rust saves it with the edits.json modification time, so out-of-date thumbnails are found and redrawn at startup and refresh (also covers edits saved during Quit). Removing all edits rebuilds it from the original. Verified live: thumbnail updated without restart, original.png and edits.json hashes unchanged, reset gives a byte-identical original thumbnail; Rust tests cover the same.
Gap: library Copy / Copy image still copy the unedited original (documented in the user guide).
<!-- SECTION:FINAL_SUMMARY:END -->
