---
id: TASK-36
title: Chrome extension from the full-page prototype
status: To Do
assignee: []
created_date: '2026-12-15T00:31:17Z'
labels:
  - browser
milestone: m-4
dependencies:
  - TASK-17
references:
  - prototypes/chrome-full-page/README.md
priority: low
type: feature
ordinal: 45000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Turns the TASK-17 prototype (prototypes/chrome-full-page) into the extension the owner installs, as decided in decision-3: browser-extension/chrome/, chrome.debugger tiles, page preparation and restore. The prototype README lists Chrome 158 quirks already worked around.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [ ] #1 The extension loads unpacked with a fixed ID and captures from its toolbar button and context menu
- [ ] #2 The test page is captured correctly at 100, 125 and 150% scale and with browser zoom: rows once and in order, lazy images loaded, fixed and sticky elements once
- [ ] #3 Errors (DevTools open, page too tall, restricted pages) show on the button
- [ ] #4 Without the app's host it downloads a PNG instead
- [ ] #5 The prototype's headless runner and checker are kept as a regression test with instructions
<!-- AC:END -->
