---
id: TASK-34
title: Editor quick styles and per-tool default style
status: To Do
assignee:
  - '@claude'
created_date: '2026-12-06T20:39:21Z'
updated_date: '2026-12-06T20:39:35Z'
labels:
  - editor
milestone: m-2
dependencies:
  - TASK-33
documentation:
  - prototypes/editor-look/a-inspector.html
priority: low
type: feature
ordinal: 34000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Part of the prototype A direction from TASK-28: one-click looks for the selected object, previewed as small swatches, as in the prototype's Quick styles section. The app now remembers a single colour and width for all tools, so a highlight and an arrow share one style.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The inspector shows a set of built-in quick styles drawn as previews of the object kind
- [ ] #2 Clicking a quick style applies it to the selected object as one undo step, or to the active tool when nothing is selected
- [ ] #3 The user can save the current style as a quick style and remove saved ones; they persist in settings.json
- [ ] #4 Each tool remembers its own last style across restarts; an older settings.json still loads
<!-- AC:END -->
