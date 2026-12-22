---
id: TASK-39.1
title: Clear hints and a reliable control bar for scrolling capture
status: Done
assignee:
  - '@claude'
created_date: '2026-12-22T18:10:48Z'
updated_date: '2026-12-22T20:51:45Z'
labels:
  - capture
milestone: m-3
dependencies: []
references:
  - src/overlay.ts
  - src/scroll-control.ts
parent_task_id: TASK-39
priority: high
type: bug
ordinal: 49000
---

## Description

<!-- SECTION:DESCRIPTION:BEGIN -->
Page-side faults (TypeScript only). The bar rebuilds its buttons on every status message, so a click that is pressed before and released after a message is lost. "Too fast: scroll back up" is also shown when the user is already above the last captured part, where scrolling up makes it worse. The overlay hint does not say that the capture starts at the visible part and only goes down (a chat opens at its end). With an adjustable selection in scrolling mode the hint says Enter captures and S scrolls, while Enter scrolls too. After S in the Window capture type the hint offers a drag, but dragging captures the whole hovered window. In scrolling mode an adjustable selection can be moved onto another monitor and is then cut without notice.
<!-- SECTION:DESCRIPTION:END -->

## Acceptance Criteria
<!-- AC:BEGIN -->
- [x] #1 A click on a bar button counts even when status messages arrive while the button is held down
- [x] #2 Every bar message fits the 560 px bar without being cut off, with a size of 1920 x 28560 px
- [x] #3 The message for a lost place does not send the user in a fixed direction
- [x] #4 The overlay hint in scrolling mode says that the capture goes down from what is visible, and names what Enter and Esc do in each state
- [x] #5 In scrolling mode a drag draws an area whichever capture type opened the overlay, and moving or resizing keeps the area on its monitor
- [x] #6 Esc closes the overlay when the capture was opened as Scrolling from Capture options
- [x] #7 Checked in the running app: S, the hints and the bar behave as above on both monitors
<!-- AC:END -->

## Implementation Plan

<!-- SECTION:PLAN:BEGIN -->
1. src/overlay/hint.ts: pure hintText(state); overlay.ts uses it. Tests.
2. src/scroll-status.ts: pure statusView(status) with the text and buttons; scroll-control.ts rebuilds the buttons only when they differ. Tests.
3. overlay.ts: drag allowed in scrolling mode from the Window type; moving, resizing and Shift-click stay on the monitor in scrolling mode; Esc cancels when opened as Scrolling.
4. Check the built pages in headless Edge with a fake Tauri, before and after. User guide. Live check in the computer slot.
<!-- SECTION:PLAN:END -->

## Implementation Notes

<!-- SECTION:NOTES:BEGIN -->
Done 2026-12-22 in overlay.ts, overlay/hint.ts, scroll-control.ts, scroll-status.ts. Checked: type check, 143 tests, and the built pages in headless Edge with a fake Tauri, before and after (a Stop click held across a status message sent nothing before and "stop" after; S in the Window type captured the whole 800x500 window before and the dragged 301x301 area after; an area moved past the monitor edge now stays on it). Open: AC 7, the running app (computer slot). The Rust side still sends "manualLost" for both directions until TASK-39.3.
<!-- SECTION:NOTES:END -->

## Final Summary

<!-- SECTION:FINAL_SUMMARY:BEGIN -->
S, the hints, drags and the bar behave as described. Checked with real keys and mouse on both monitors: hints follow S and Esc, a drag onto the other monitor stops at the edge, bar text fits, Stop counts.
<!-- SECTION:FINAL_SUMMARY:END -->
