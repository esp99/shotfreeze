---
id: TASK-14
title: Export and copy the edited image
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:32Z'
updated_date: '2026-12-05T21:06:49Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-9
priority: high
type: feature
ordinal: 14000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The edited result has to leave the app: pasted into chats and documents or saved as a file.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Copy puts the flattened edited image on the clipboard
- [x] #2 Export saves a PNG that matches what the editor shows at 100% zoom
- [x] #3 Export does not modify the stored original or edits
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. src/editor/export.ts: pure exportArea(imageSize, crop?) (crop clamped and rounded to whole image pixels, output size), renderEditedImage(original, annotations, crop?) drawing the original at native resolution plus drawAnnotations(ctx, annotations, original) onto a new canvas, canvasToPng (toBlob -> bytes), defaultExportFileName(capturedAt). Node tests for the pure parts.
2. Rust src-tauri/src/export.rs: copy_png_to_clipboard (raw PNG bytes as the IPC body, decoded with the image crate, written via tauri-plugin-clipboard-manager like the library's Copy) and export_png (raw PNG bytes + capture-id header; Rust shows the save dialog via tauri-plugin-dialog with a default name from the capture time, appends .png, refuses paths inside the library folder, writes atomically through a temp file). Unit tests for the path rules.
3. Editor: Copy and Export buttons in a new toolbar group, Ctrl+C / Ctrl+S (ignored while a text field has focus), status feedback in #save-status. Export never touches the autosaver, edits.json or original.png.
4. Verify: npm test, npm run build, cargo test, cargo build. Live checks left to the coordinator.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (worktree branch):
- src/editor/export.ts: exportArea(imageSize, crop?) (pure: crop normalized, snapped outwards to whole pixels, clamped to the image; empty/outside crop falls back to the whole image), renderEditedImage(original, annotations, crop?) -> HTMLCanvasElement at native resolution (translate by -crop, drawImage without smoothing, drawAnnotations(ctx, annotations, original)), canvasToPng(canvas) -> Uint8Array via toBlob. Tests: src/editor/export.test.ts.
- render.ts: drawAnnotations gained the agreed optional third parameter source?: CanvasImageSource (unused until TASK-13).
- src-tauri/src/export.rs: copy_png_to_clipboard (raw PNG IPC body -> image crate decode -> RGBA -> tauri-plugin-clipboard-manager write_image, same route as the library's Copy) and export_png (raw PNG body + capture-id header; Rust opens the save dialog via tauri-plugin-dialog parented to the editor window, suggested name 'Snapshot YYYY-MM-DD HHMMSS.png' from the capture time, appends .png if missing, refuses any path inside the library folder (canonicalized), writes atomically via write_file_atomically). Returns the written path or null on cancel. No capability changes needed: custom commands are allowed and the dialog is opened from Rust, not JS.
- Editor: Copy and Export… buttons in a new toolbar group; Ctrl+C / Ctrl+S (ignored when an input/select/textarea/contenteditable has focus); feedback in #save-status ('Copying…', 'Copied to the clipboard', 'Exporting…', 'Exported to <path>', 'Export cancelled', 'Could not copy/export: <error>' in the failed style). Export uses currentDocument() (what the editor shows) and never calls the autosaver, so edits.json and original.png are not written. Crop: editor passes no crop yet; TASK-10 passes the document's crop as the third argument of renderEditedImage.

Verification in the worktree (no live app run, per coordination): npm test 42/42 (6 new exportArea tests: whole image, exact crop, fractional edges snap outwards, backwards crop, clamping, empty/outside/NaN fallback); npm run build clean; cargo test 22/22 (new: suggested file name, .png extension rules, library-folder detection incl. '..' and sibling 'library2'); cargo build clean, no warnings. All three ACs need the live Windows check (clipboard paste, PNG vs editor at 100%, hashes of original.png/edits.json before and after export).

Live 2026-12-05: Copy put a 600x401 image on the clipboard; Export… through the save dialog (suggested 'Snapshot 2026-12-05 215108.png') wrote the PNG. With the editor at 100% on the 150% monitor, editor screenshot, clipboard image and exported PNG are identical (0 of 240,600 px differ). With a crop (480x340, on the 100% monitor) the copy matches the screen except 2 px differing by 1 level at an arrowhead edge. original.png and edits.json hashes unchanged by export. Found and fixed on the way: on scaled displays the editor canvas buffer was sized from the rounded clientHeight (821 rows shown in 820 device px), so the browser resampled it and the editor at 100% was slightly soft; viewSize() now uses the fractional getBoundingClientRect size. Before the fix 116,272 px differed by up to 149 levels.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Copy and Export… flatten the original plus annotations (and the crop) at native resolution; export goes through a Rust save dialog and never touches the stored original or edits. Verified live pixel for pixel against the editor at 100%, including on a 150% display after fixing the editor canvas sizing there.
<!-- SECTION:FINAL_SUMMARY:END -->
