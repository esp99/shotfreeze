---
id: TASK-31
title: Library context menu with Copy file path
status: Done
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:02Z'
updated_date: '2026-12-06T21:15:44Z'
labels:
  - library
milestone: m-2
dependencies: []
priority: medium
type: feature
ordinal: 31000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Right-clicking a thumbnail in the library shows the WebView default menu, which offers to copy internal image links such as http://snapshot.localhost/thumbnail/<id>. Those links only work inside the app and mean nothing to the user. The owner wants a way to copy the capture's path on disk, for pasting into other apps or chats.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Right-clicking a library card shows the app's own menu instead of the WebView default menu
- [x] #2 The menu offers Open in editor, Copy image, Copy file path, Show in folder and Delete
- [x] #3 Copy file path puts the full Windows path of the capture's original PNG on the clipboard as text
- [x] #4 The menu closes on Esc, on a click elsewhere, and after choosing an item, and stays inside the window
- [x] #5 The user guide describes the menu
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Rust command copy_capture_path (original PNG path to the clipboard as text). 2. src/context-menu.ts: small menu, kept inside the window, closes on Esc/outside click/blur/choice; arrow keys move. 3. Library cards open it on contextmenu; card actions shared with the buttons; Delete arms first. 4. Docs.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Live via CDP (test library): menu lists the five items; opened at 10000,10000 it stays inside the 1100x760 window; Esc and an outside pointerdown close it; Copy file path closes it, shows a notice and the Windows clipboard holds D:\...\original.png; Delete arms (Confirm delete) and keeps the menu open; contextmenu default is prevented. The path is the untouched original: edits are not in it.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Right-click on a library card shows the app's own menu (Open in editor, Copy image, Copy file path, Show in folder, Delete) instead of the WebView menu with internal snapshot.localhost links. Copy file path copies the original PNG's full path (new command copy_capture_path). New src/context-menu.ts. Verified live through CDP.
<!-- SECTION:FINAL_SUMMARY:END -->
