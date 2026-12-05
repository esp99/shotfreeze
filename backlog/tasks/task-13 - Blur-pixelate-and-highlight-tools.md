---
id: TASK-13
title: Blur, pixelate, and highlight tools
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T07:48:29Z'
updated_date: '2026-12-05T21:07:10Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-9
priority: high
type: feature
ordinal: 13000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Screenshots often contain private data that must be hidden before sharing, and highlighting draws attention to the relevant part.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Blur and pixelate apply to a resizable rectangle and remain editable
- [x] #2 Exported images contain no recoverable original pixels under a blur or pixelate area
- [x] #3 Highlighter marks text areas with a translucent colour
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. model.ts: new box kinds blur, pixelate, highlight (EDITS_VERSION stays 1; additive). Helpers isRedaction() and drawingOrder(): redactions first, then every other annotation in document order.
2. New pure module src/editor/redact.ts on ImageData-like buffers: blockAverages, pixelate (block averages anchored at the box's top-left), blur (block averages -> clamped box blur on the small grid -> bilinear upscale), all output opaque. Output depends only on block averages, never on single original pixels; edges use clamp-to-edge inside the box (no transparent fade, no sampling outside). Unit tests incl. no shared values with a crafted pattern and invariance to within-block pixel changes.
3. render.ts: drawAnnotations(context, annotations, source?) / drawAnnotation(..., source?). Blur/pixelate read the ORIGINAL pixels of the box (rounded outwards to whole pixels, clipped to the image) and draw the processed patch; patches cached per source and annotation id keyed by geometry + params. Missing or unreadable source: neutral grey placeholder. Highlight: colour filled rectangle with multiply blending at partial alpha.
4. Layering: blur/pixelate always draw first, directly over the original, then all other annotations in order; hit testing follows the same order. Redactions and highlights are hit on their interior.
5. editor.ts/editor.html: Blur (B), Pixelate (P), Highlight (H) tools; pass the original image to drawAnnotations.
6. Verify with npm test and npm run build; live checks left to the coordinator.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Implementation (worktree branch, not yet verified live):
- model.ts: new box kinds blur, pixelate, highlight (edits.json stays version 1; same box fields and style). Helpers isRedaction, isFilledBox, drawingOrder.
- Layering: blur and pixelate are computed from the ORIGINAL image's pixels only and always drawn first, directly on the image; every other annotation (rectangles, arrows, highlights, later text) is drawn on top in document order. So a blur never wipes out an arrow, and annotations never leak into a blur. Hit testing (annotationAt) uses the same order. Blur, pixelate and highlight are hit anywhere inside their box.
- src/editor/redact.ts (pure, unit-tested): blockEdges splits a box into blocks of at least N pixels (shared out evenly, so no 1-pixel sliver blocks at the right/bottom edges); blockAverages; pixelate (block size 12 px); blur = block averages (6 px) -> box blur radius 2 blocks x 3 passes on the block grid, clamped at the edges -> bilinear upscale. Output is always opaque and depends only on block averages, so no original pixel value survives and nothing outside the box is sampled. Strength is fixed (no UI control).
- render.ts: drawAnnotations(context, annotations, source?) and drawAnnotation(context, annotation, source?). The box is rounded outwards to whole image pixels and clipped to the image, the original's pixels there are read with an OffscreenCanvas + getImageData, processed, and drawn at whole-pixel coordinates. Patches are cached per source image (WeakMap) and annotation id, keyed by kind + covered pixel rect; entries of removed annotations are dropped. Missing/unreadable source draws a solid grey placeholder (never the original). Highlight: filled rect, multiply blend at 50% opacity, in the current colour.
- Editor: Highlight (H), Blur (B), Pixelate (P) tool buttons; the render call passes the original image.
- Tests: npm test 50/50 (new: block layout, averages, pixelate values incl. edges, no original colour left from a 1-px checkerboard incl. odd sizes, output invariant to pixel swaps inside a block, blur smoothness/flat areas, opacity, edge clamping, covered-pixel rounding/clipping, kinds round-trip edits.json v1, drawing order, filled hit testing). npm run build clean.
- Performance: on this (loaded) machine a full-HD blur takes ~0.5 s and pixelate ~0.12 s once; typical boxes take a few ms. Patches are recomputed only when the geometry changes, so dragging a very large blur may stutter.

Live 2026-12-05: blur and pixelate drawn; exported PNG: 0 of 16,896 blurred pixels equal the original, pixelated area is solid block colours (0.8% coincidental matches with block averages). Highlight shows as a translucent band. Not yet checked live: resizing a blur/pixelate box after drawing (AC #1) and how dragging a large blur feels.

Live: blur selected and resized by its top-left handle (180x100 -> 230x130); the patch was recomputed for the new area and saved.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Blur, pixelate and highlight tools. Redactions are computed from block averages of the original only, drawn first, and stay editable. Verified live, including that no exported pixel under a blur equals the original.
<!-- SECTION:FINAL_SUMMARY:END -->
