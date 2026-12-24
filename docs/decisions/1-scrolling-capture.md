---
id: decision-1
title: 'Scrolling capture: synthetic wheel scrolling with row-matching stitch'
date: '2026-12-06T09:14:36Z'
status: proposed
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Content taller than the screen needs a capture that scrolls and stitches (TASK-15/TASK-16). Options compared:
1. Auto-scroll with synthetic mouse-wheel input (SendInput to the window under the pointer), grab after each step, stitch by matching pixel rows. Hands-free and exact for sharp UI content. Risks: smooth scrolling needs settle time; notch distance differs per app (Notepad 54 px/notch, Edge 100 px/notch); a few apps ignore synthetic wheel input; lazy-loaded or animated content changes between frames.
2. Manual scroll while frames are grabbed: the user scrolls, the app grabs about 10 frames per second and stitches the same way. Works wherever the user can scroll; needs user effort and fails if they scroll faster than one screen per frame.
3. Control-specific scrolling (UI Automation ScrollPattern, WM_VSCROLL): exact page steps for classic controls, but browsers and custom-drawn apps do not support it.
4. Browser full-page capture through an extension or DevTools (TASK-17): best for web pages, useless for desktop apps.
Prototype (src-tauri/examples/scroll_stitch.rs, run 2026-12-06 on the 100% monitor): Notepad 300 lines -> 760x5407, continuous, 11.6 s; Edge page with a sticky header, 200 items -> 860x6714, continuous, header kept once, 20 s. With 5 notches Edge scrolled 500 of 510 band rows, leaving too little overlap: step size must adapt.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
Use option 1 as the default: synthetic wheel scrolling with exact row-hash matching between consecutive frames, fixed header/footer detection (unchanged rows at the top and bottom of the frame are kept once), and stopping when a frame no longer changes. Adapt the step: start with 1 notch, measure pixels per notch, then scroll about half the scrolling band per step. Offer option 2 (manual scrolling while grabbing) as the fallback with the same stitcher, for apps that ignore synthetic input. Leave web pages to the Chrome extension (TASK-17) if exactness beyond the visible region matters.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
The stitcher is a pure function over frames and can be unit-tested with synthetic images. Capture runs on a background thread with a small stop control; Esc or Stop ends it early and keeps what was captured (until December 2026 a click did too, but the app below reacted to it). Needs tolerance for blinking carets and animated content (ignore a few mismatched rows) and a height limit. Scaled monitors and region selection reuse the overlay; the selected region must sit inside one monitor.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
Manual-only scrolling (simpler, more user effort); UI Automation scrolling (classic controls only); image-feature matching (more robust to small changes, much more complex and slower).
<!-- SECTION:ALTERNATIVES:END -->

