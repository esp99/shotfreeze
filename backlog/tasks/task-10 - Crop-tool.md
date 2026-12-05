---
id: TASK-10
title: Crop tool
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:21Z'
updated_date: '2026-12-05T21:06:49Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-9
priority: high
type: feature
ordinal: 10000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Captures often include more than needed; cropping should be reversible like every other edit.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Crop can be applied, adjusted, and removed later without losing the original pixels
- [x] #2 Export uses the cropped area
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Data: optional crop?: Box (image pixels) on EditsDocument and edits.json (still version 1); parse (ignore unusable, normalize backwards), serialize only when present; setCrop document operation; existing annotation operations carry the crop over.
2. Pure crop geometry in src/editor/crop.ts: clamp/snap to whole pixels inside the image (whole-image crop = no crop), effectiveCrop(image, crop) as the shown/exported rectangle, handles, resize, move, draw-new. Region fit/100% helpers in viewport.ts.
3. Editor: Crop tool (C) shows the whole image with the crop frame, 8 handles, darkened outside and a size label; drag handles, move inside, or draw a new area; Enter, double-click, or switching tools applies (one undo step); Esc abandons; Reset crop button removes it. Outside the Crop tool only the cropped area is drawn (clipped) and Fit/100% centre on it; hidden annotations cannot be picked. Annotations are never moved.
4. Export (AC #2): TASK-14 owns renderEditedImage; the coordinator passes doc.crop (or effectiveCrop(imageSize, doc.crop)) after merging.
5. Tests (crop, model, viewport), npm test, npm run build; live verification left to the coordinator.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (worktree branch, not yet merged or run live):
- edits.json: optional crop { x, y, width, height } in original-image pixels next to annotations, still version 1. Old files load without a crop; files without a crop are saved without the field. Unusable crops are ignored; backwards ones normalized; clamping to the image happens once the image size is known (crop.ts effectiveCrop).
- src/editor/model.ts: EditsDocument/EditsFile.crop, parseCrop, setCrop; addAnnotation/replaceAnnotation/removeAnnotation now spread the document so the crop survives annotation edits.
- src/editor/crop.ts: clampCrop (whole pixels, inside the image, whole image = undefined), effectiveCrop (shown/exported rectangle; full image without crop), handles, resizeCrop, moveCrop, cropFromDrag, containsPoint, sameBox.
- src/editor/viewport.ts: fitViewportToRegion and viewportAtZoomOnRegion (Fit and 100% centre the cropped area).
- src/editor.ts + editor.html: Crop tool (C) and Reset crop button; crop frame with darkened outside, 8 handles and a W x H label; drag handles, drag inside to move, drag outside (or anywhere when uncropped) to draw a new area; Enter, double-click, switching tools, or closing the window applies it as one undo step; Esc abandons and returns to Select; undo/redo update the frame. Outside the Crop tool the canvas clips image and annotations to the crop and annotations outside it cannot be picked. Annotation coordinates are never changed.
- Export (AC #2): src/editor/export.ts belongs to TASK-14. After merging, call renderEditedImage(original, doc.annotations, doc.crop) (doc.crop is clamped and whole-pixel when written by the editor; effectiveCrop(imageSize, doc.crop) gives the exact output rectangle for hand-edited files).
- Verified: npm test 56/56 (new crop, model crop round-trip/backward-compat/setCrop, viewport region tests), npm run build clean. No Rust changes (edits.json is passed through as opaque JSON).
- Needs live verification in the app; ACs left unchecked.

Live 2026-12-05: crop drawn and applied with Enter (one saved crop), Reset crop removed it, a new crop replaced it; it survives close and reopen; original.png hash unchanged. Copy gives exactly the cropped 480x340 area and matches the editor at 100%. Cosmetic: at a 1280-CSS-px wide window the crop hint wraps the info bar to a second line, so the image jumps ~30 CSS px when entering/leaving the Crop tool at 100%.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Non-destructive crop stored in edits.json, applied/adjusted/removed in the Crop tool; display, copy and export use the cropped area. Verified live.
<!-- SECTION:FINAL_SUMMARY:END -->
