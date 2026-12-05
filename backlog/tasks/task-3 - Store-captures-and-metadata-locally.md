---
id: TASK-3
title: Store captures and metadata locally
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:02Z'
updated_date: '2026-12-05T08:51:06Z'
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
- [x] #1 Each capture saves the original image as a lossless PNG in a local library folder
- [x] #2 Metadata (time, size, source monitor or window title) is persisted and survives restart
- [x] #3 Edits are stored separately from the original so the original is never overwritten
- [x] #4 Deleting a capture removes its image, edits, and metadata
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. One folder per capture under %LOCALAPPDATA%\local.snapshotmanager.desktop\library\<id>\: original.png (lossless, written once), metadata.json (time, size, source), edits.json (opaque JSON from the editor).
2. Write new captures into a .partial folder and rename into place; write edits and settings atomically (temp file + rename).
3. Validate IDs coming from the front end so they cannot escape the library folder.
4. Commands: list_captures, delete_capture, load_edits, save_edits, library_folder.
5. Unit tests with tempfile for round trip, restart, edit isolation, delete, and path traversal; verify save and delete through the app.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Chose plain JSON files over SQLite: one folder per capture makes delete a single folder removal and keeps the original physically separate from the edits. Rust tests (6) pass: lossless PNG round trip is pixel-exact, metadata survives reopening the library, saving edits twice leaves original.png byte-identical, delete removes the folder and the capture disappears from the list, ../ and ..\\ IDs are rejected, and partial or damaged folders are skipped. In the app, the hotkey and the tray's New capture each wrote original.png (1920x1080) and metadata.json, the main window listed the capture after the app restarted, and the Delete button removed the folder. The editor will write edits.json once TASK-9 exists; for now only tests exercise it.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added src-tauri/src/library.rs. Each capture lives in its own folder with original.png (lossless, never rewritten), metadata.json, and an optional edits.json. New captures are written to a .partial folder and renamed into place, and edits are written atomically. Front-end IDs are validated. Exposed list/delete/load_edits/save_edits commands. Verified by 6 unit tests and through the app (capture, list after restart, delete). Follow-up: edits.json has no schema yet; TASK-9 defines it.
<!-- SECTION:FINAL_SUMMARY:END -->
