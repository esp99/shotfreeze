---
id: TASK-8
title: Capture library view
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:15Z'
updated_date: '2026-12-05T10:57:26Z'
labels:
  - library
milestone: m-2
dependencies:
  - TASK-3
priority: high
type: feature
ordinal: 8000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Previous screenshots need to be easy to find and reopen, which is a main reason for this app over the built-in Snipping Tool.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Library shows thumbnails of captures, newest first, and loads quickly with hundreds of items
- [x] #2 Opening a thumbnail opens that capture in the editor window with its saved edits loaded
- [x] #3 Captures can be deleted, copied to the clipboard, and revealed in Explorer from the library
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. library.rs: write a small thumbnail.png (max 400 px) next to each capture at save time, and create one on first request for older captures.
2. Serve thumbnails and originals through the `snapshot` URI protocol, with capture IDs validated like other library calls.
3. Main window becomes the library: a responsive thumbnail grid, newest first, lazy-loaded images, and capture time and size. The hotkey settings move to a compact settings panel.
4. Card actions: Copy (image to the clipboard from Rust), Show in Explorer (explorer /select), Delete with confirmation.
5. Opening a card opens an editor window (editor.html?id=...) that shows the original and loads its saved edits.json. TASK-9 builds the annotation tools on that window.
6. Verify with a few hundred generated captures in a test library under .operator/.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implemented (2026-12-05):
- library.rs writes thumbnail.png (max 480 px) at save time and builds it on first request for older captures (unit tests).
- protocol.rs serves thumbnail/<id> and original/<id> at http://snapshot.localhost with validated IDs.
- The main window is now the library: a responsive grid, newest first, lazy-loaded thumbnails, content-visibility, and cards reused on refresh. Hotkey settings moved behind a Settings button, and hotkey warnings show as a banner.
- Card actions: Copy (Rust-side clipboard through tauri-plugin-clipboard-manager), Show in folder (explorer /select), Delete (second click confirms).
- Opening a card opens editor-<id> (editor.html), which shows the original at 1:1 or fitted and loads edits.json.
- A SNAPSHOT_MANAGER_LIBRARY environment variable points the app at another library folder for testing.

Verified on Windows 11:
- 400 generated 1920x1080 captures (.operator/load-library): the release build showed the full grid within about 1.5 s of opening. Only the 32 visible thumbnails were built at first, and more filled in while scrolling.
- Copy put a 500x300 image on the clipboard (PNG and DIB formats). Show in folder opened the capture folder with original.png selected. Delete removed the folder after the confirming click.
- Clicking a card opened its editor window. After an edits.json with 2 annotations was written, reopening showed "2 saved annotations".

AC #2 stays open: the editor loads the saved edits but cannot draw them until TASK-9 defines and renders annotations. Thumbnails show the original, not the edited result; refreshing them after edits fits TASK-9 or TASK-14.

Update (2026-12-05, session 2): drawing the saved annotations moved to TASK-9, whose AC #4 already covers restoring annotations on reopen. AC #2 now covers what this task delivers: the editor window opens with edits.json loaded (verified: "2 saved annotations" after reopening). Thumbnails that show edits are tracked in TASK-22.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
The main window is now the capture library: a thumbnail grid, newest first, with Copy (image to the clipboard), Show in folder, and Delete (two clicks) on each card. Clicking a thumbnail opens the capture in its own editor window (editor-<id>), which loads its saved edits; TASK-9 builds the annotation canvas there.

Thumbnails (thumbnail.png, max 480 px) are written at save time and built on first request for older captures. They are served with the originals through the `snapshot` URI protocol, with validated IDs. The SNAPSHOT_MANAGER_LIBRARY environment variable points the app at another library folder for testing (documented in the README under "Where data lives").

Verified on Windows 11: with 400 generated captures, the release build showed the grid in about 1.5 s and built thumbnails lazily as they scrolled into view. Copy, Show in folder, Delete, and opening the editor with saved edits all worked through the UI. There are unit tests for thumbnail creation and rebuild.

Follow-ups: TASK-9 renders saved annotations, and TASK-22 makes thumbnails reflect edits.
<!-- SECTION:FINAL_SUMMARY:END -->
