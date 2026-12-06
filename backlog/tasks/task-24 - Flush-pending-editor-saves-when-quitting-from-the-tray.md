---
id: TASK-24
title: Flush pending editor saves when quitting from the tray
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T19:57:09Z'
updated_date: '2026-12-06T09:06:16Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: medium
type: bug
ordinal: 24000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The editor auto-saves edits.json 500 ms after each change and flushes on window close. Quitting the whole app from the tray menu exits the process without closing editor windows through that path, so an edit made in the last half second before Quit can be lost.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 An edit made immediately before Quit from the tray is in edits.json after restart
- [x] #2 Quit still completes promptly when no editor is open or a save fails
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Tray Quit calls editor::quit_after_saving: if editors are open, emit app-quitting and wait (max 4 s) until every editor acknowledges with editor_ready_to_quit or is destroyed, then exit.
2. Editor (lifecycle.ts) on app-quitting: finish typing, draft, and crop like on close, flush the autosaver with a 2.5 s limit, then acknowledge, also when saving failed.
3. Live test: type into a text box without finishing, Quit from the tray, restart, check edits.json; quit with no editor open.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Tray Quit now emits app-quitting; each editor finishes typing/draft/crop, flushes (max 2.5 s) and answers editor_ready_to_quit; Rust exits when all answered or a window is destroyed, after 4 s at the latest. A second Quit click is ignored.
Live (tauri dev, test library): typed text left unfinished in a text box, Quit from the tray -> edits.json contains it; after restart the editor loads it. Quit with no editor: exit about 1 s after choosing Quit (incl. tray UI). Quit with a failing save (edits.json made a folder): exit after 1.5 s. Test helpers: .operator/tray-quit.ps1, type-unfinished.mjs.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Quit from the tray saves open editors first: Rust asks every editor to save (event app-quitting) and exits once all answered (editor_ready_to_quit) or after 4 s. Editors reuse the close path's finishing step (text being typed, colour preview, crop). Verified live: unfinished typing survives Quit and restart; Quit stays prompt with no editor and with a failing save.
<!-- SECTION:FINAL_SUMMARY:END -->
