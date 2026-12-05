---
id: TASK-28
title: 'Spike: friendlier editor look and feel'
status: To Do
assignee: []
created_date: '2026-12-05T21:21:01Z'
updated_date: '2026-12-05T21:21:09Z'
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
- [ ] #1 Two or three distinct HTML prototypes of the editor UI, viewable in a browser, each showing the toolbar, the canvas area, and the properties of a selected rectangle, arrow and text box
- [ ] #2 Each prototype shows how to set outline colour, fill colour, fill on or off with transparency, line width, and quick style presets for the selected object
- [ ] #3 A short comparison of the prototypes (strengths, effort, impact on edits.json and the style model) is recorded in the task
- [ ] #4 The owner picks a direction, and follow-up implementation tasks with acceptance criteria are created in the backlog
<!-- AC:END -->
