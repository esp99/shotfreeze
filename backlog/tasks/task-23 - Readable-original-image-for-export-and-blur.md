---
id: TASK-23
title: Readable original image for export and blur
status: In Progress
assignee:
  - '--plan'
created_date: '2026-12-05T19:57:08Z'
updated_date: '2026-12-05T19:57:15Z'
labels:
  - editor
milestone: m-2
dependencies: []
priority: high
type: task
ordinal: 23000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Export (TASK-14) and blur/pixelate (TASK-13) draw the original onto a canvas and read the pixels back. The original is served from the snapshot protocol, which is a different origin from the editor page, so without CORS the canvas becomes tainted and getImageData/toBlob throw. The protocol already sends Access-Control-Allow-Origin: *; the editor must also request the image in CORS mode.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The editor loads the original in CORS mode and its canvas stays readable (getImageData on a canvas holding the original does not throw) in the running app
- [ ] #2 Library thumbnails and overlay frames still load
<!-- AC:END -->
