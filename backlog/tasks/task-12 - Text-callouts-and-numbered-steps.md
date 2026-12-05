---
id: TASK-12
title: Text, callouts, and numbered steps
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:26Z'
updated_date: '2026-12-05T21:06:50Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-9
priority: medium
type: feature
ordinal: 12000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Explaining a screenshot needs labels: plain text, speech-bubble callouts that point at something, and auto-numbered step markers for walkthroughs.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Text boxes support font size and colour and can be re-edited
- [x] #2 Callouts have a movable pointer tail
- [x] #3 Step markers number themselves automatically and renumber when one is deleted
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. model.ts: add three label kinds (text, callout, step) as a third annotation family alongside box and segment: text {x,y (top-left), text, fontSize}, callout {x,y (bubble top-left), text, fontSize, tail}, step {x,y (centre), fontSize}. Parse/serialize them in edits.json v1 (backward-compatible addition; blank text entries are skipped on load).
2. New pure module src/editor/labels.ts: text layout (lines, width, height; canvas measureText via OffscreenCanvas in the webview, character-width estimate in Node tests), bubble box and tail wedge, step radius, hit testing, handles (callout tail), move, step numbering derived from document order (never stored, so deleting or undoing renumbers automatically), contrasting text colour.
3. geometry.ts: early branches delegating label kinds to labels.ts (bounds, hit test, handles incl. 'tail', move, resize).
4. render.ts: draw text, callouts (rounded bubble + tail wedge + text), and numbered steps in image pixels, so export (TASK-14) gets them for free; drawAnnotations computes step numbers.
5. editor.ts/editor.html: Text (T), Callout (K), Step (N) tools; font size select (image pixels, remembered in localStorage); DOM textarea overlay with transparent text while typing (canvas shows the real rendering), committed on Esc/Ctrl+Enter/click outside/blur; empty text removes the annotation; re-edit by clicking with Text/Callout tool or double-click with Select. Keyboard shortcuts ignored while typing.
6. Unit tests (labels.test.ts, model tests for the new kinds), npm test + npm run build. Live checks left to the coordinator.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (worktree branch, not yet verified live):
- Model (src/editor/model.ts): three new kinds in edits.json v1, a backward-compatible addition: text {x, y (top-left), text, fontSize}, callout {x, y (bubble top-left), text, fontSize, tail {x,y}}, step {x, y (centre), fontSize}. All in image pixels; style.color is used, strokeWidth ignored. fontSize is clamped to 6..400, default 24. Blank text entries and entries without a position/tail are skipped on load; CRLF in text becomes LF.
- Step numbers are derived, not stored: stepNumbers() numbers steps by document order (creation order; moving/restyling keeps a step's place). Deleting a step renumbers the rest, undo restores the old numbers, and there is nothing to keep in sync.
- src/editor/labels.ts (pure): text layout (no wrapping, line height 1.25 em, measured with an OffscreenCanvas in the WebView and a character estimate in Node), bubble box (padding 0.5 em), tail wedge, step radius (0.9 em), hit testing (labels are solid: hit anywhere inside), callout 'tail' handle, move, placement of new labels, contrasting text colour.
- src/editor/geometry.ts: early label branches (bounds, hit test, handles, move, resize->tail).
- src/editor/render.ts: draws text, callouts (rounded bubble + tail in one path, soft shadow, black/white text by luminance) and steps (filled circle, white ring, bold number) in image pixels; drawAnnotations computes step numbers, so export through drawAnnotations includes them.
- src/editor/label-tools.ts: tool decisions (click/drag/re-edit, applying a finished edit, empty text removes), text-field placement, font size default in localStorage ('editor.fontSize'), since settings.json's editorStyle is Rust-validated and this task avoided Rust changes.
- src/editor/text-field.ts: textarea overlay with transparent text over the canvas rendering (canvas stays WYSIWYG); Enter = new line, Esc / Ctrl+Enter / click outside / blur = finish; isTypingTarget() keeps all editor shortcuts (letters, Delete, Ctrl+Z) away from typing.
- editor.ts/editor.html/editor.css: Text (T), Callout (K), Step (N) buttons, Size select (image pixels), dblclick with Select edits text, Ctrl+Z inside the field is the field's own undo; one undo step per finished text edit.
Verified in the worktree: npm test 50/50 (14 new in labels.test.ts), npm run build clean. Live app checks left to the coordinator.

Live 2026-12-05: text typed and committed with Esc; double-click with Select reopened it for editing and replaced the text; font size change applied to the selected text. Callout drawn by dragging from target to bubble; its tail tip dragged from (520,360) to (560,390). Three steps numbered 1-3; deleting the first renumbered the others 1 and 2. All survived close and reopen.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Text boxes, callouts with a movable tail, and self-numbering steps. Verified live.
<!-- SECTION:FINAL_SUMMARY:END -->
