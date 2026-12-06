---
id: TASK-7
title: Post-capture actions
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:11Z'
updated_date: '2026-12-06T08:51:23Z'
labels:
  - capture
milestone: m-1
dependencies:
  - TASK-4
priority: high
type: feature
ordinal: 7000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
After a capture the user usually wants to paste it right away, or annotate it first.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Every capture is saved to the library automatically
- [x] #2 Capture can be copied to the clipboard and pasted into other apps as an image
- [x] #3 Capture can be opened directly in the editor
- [x] #4 The default post-capture action is configurable
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Add an after-capture setting (save only, copy, open in editor, copy and open) to settings.rs; unknown values fall back to the default without losing other settings.
2. After the overlay saves a capture, run the chosen action on the background thread: copy the in-memory image to the clipboard and/or open the editor window (shared helper in editor.rs).
3. Add get/set commands and a select in the main window's Settings panel.
4. Unit tests for the setting; live check with scripts/capture-test.ps1 plus clipboard and editor-window checks.
5. Update user-guide and code-map.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Default after-capture action is Copy (like Snipping Tool); Save only, Open in editor, and Copy + editor are in Settings. Copy uses the in-memory image, so nothing is read back from disk. An unknown afterCapture value falls back to the default without losing the hotkey.
Verified live (tauri dev, primary 100% monitor, test library): region capture with each action. Copy: clipboard image identical to original.png (0 px differ). Edit: editor window opens in the foreground, clipboard untouched. Copy+edit: both. Save only: neither. Setting changed through the Settings select (UI Automation) and written to settings.json. cargo test 26/26, tsc clean, node tests pass.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Added the after-capture setting (settings.rs AfterCapture: copy by default, edit, copyAndEdit, save). overlay.rs runs it on the save thread after the capture is in the library, using a shared clipboard helper (export.rs) and open_editor_window (editor.rs). The main window's Settings panel has an 'After a capture' select. Verified each action live on the primary monitor; unit tests cover defaults, round trip, and unknown values. Owner: confirm Copy is the default you want.
<!-- SECTION:FINAL_SUMMARY:END -->
