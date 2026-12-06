---
id: TASK-28
title: 'Spike: friendlier editor look and feel'
status: Done
assignee:
  - '@claude'
created_date: '2026-12-05T21:21:01Z'
updated_date: '2026-12-06T20:39:49Z'
labels:
  - editor
milestone: m-2
dependencies: []
references:
  - >-
    https://www.neatnettricks.com/wp-content/uploads/snagit-screenshot-1400x760.png
  - https://camtasia-training.de/wp-content/uploads/2021/12/Snagit-Editor.jpg
  - >-
    https://www.groovypost.com/reviews/techsmith-snagit-13-best-screenshot-editing-tool/
documentation:
  - docs/product.md
priority: medium
type: spike
ordinal: 28000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
The editor tools work (TASK-9 to TASK-14), but the owner finds the toolbar UI plain and editing an object indirect. The owner likes how the Snagit editor works: a selected object shows its own properties in a side panel or quick-styles strip. For a rectangle, for example, it is easy to change the outline colour, the fill colour, whether the fill is transparent, and the line width. Today there is one colour, one width and a Fill checkbox that fills with the outline colour. This spike explores designs and ends with concrete follow-up tasks; it does not change the app. The proposals must be our own design that takes ideas from those tools; they must not copy the Snagit layout, icons or artwork. Static HTML prototypes are fine (kept under .operator/ or a prototypes folder, no app wiring needed) so the owner can compare them in a browser.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 Two or three distinct HTML prototypes of the editor UI, viewable in a browser, each showing the toolbar, the canvas area, and the properties of a selected rectangle, arrow and text box
- [x] #2 Each prototype shows how to set outline colour, fill colour, fill on or off with transparency, line width, and quick style presets for the selected object
- [x] #3 A short comparison of the prototypes (strengths, effort, impact on edits.json and the style model) is recorded in the task
- [x] #4 The owner picks a direction, and follow-up implementation tasks with acceptance criteria are created in the backlog
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. Three static prototypes in prototypes/editor-look/ sharing a mock scene (rectangle, arrow, text box) and a style model: A inspector panel, B floating style bar, C style gallery strip.
2. Check them in headless Edge (no script errors, screenshots per selection).
3. Record the comparison in the task and index.html.
4. Owner picks a direction; then create implementation tasks.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Prototypes: open prototypes/editor-look/index.html in a browser (A a-inspector.html, B b-floating.html, C c-gallery.html). Own icons and layout; nothing copied from Snagit.
Comparison:
- A Tool rail + inspector panel: everything visible, room to grow (dash, shadow, arrange), easiest to learn; costs ~260 px width, weak in narrow windows. Effort medium.
- B Floating style bar at the selection: most canvas space, controls where you look; can cover nearby content, two clicks for most settings, placement must follow zoom/pan. Effort medium-high.
- C Style gallery strip (second toolbar row): one-click looks with previews, good for repeated styles; two rows, cramped fine-tuning, depends on good defaults. Effort medium.
Style model impact (all three): Style gets fillColor (fill on when set) + fillOpacity; color stays the outline; width 0 = no outline for closed shapes and labels; text/callout get textColor and bubble fill; arrows get heads (end/both/none). Old fill:true reads as fillColor=color, opacity 1, so edits.json can stay version 1 with optional fields. settings.json: one default style per tool plus saved quick styles. render.ts/export.ts draw the new fields; toolbar + updateControls are replaced.
My recommendation: A, possibly with C's style previews as its Quick styles section (A already shows them); B's floating bar could come later as a shortcut.
Waiting for the owner's pick (AC #4).

Owner picked A on 2026-12-06. Follow-ups: TASK-32 (style model), TASK-33 (tool rail + inspector), TASK-34 (quick styles, per-tool style).
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
Three static prototypes in prototypes/editor-look/ (A inspector panel, B floating bar, C style gallery) with a comparison. The owner chose A. Implementation is split into TASK-32, TASK-33 and TASK-34.
<!-- SECTION:FINAL_SUMMARY:END -->
