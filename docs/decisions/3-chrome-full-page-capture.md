---
id: decision-3
title: >-
  Chrome full-page capture: extension in this repo, chrome.debugger tiles,
  native messaging into the library
date: '2026-12-15T00:31:17Z'
status: proposed
---
## Context

<!-- SECTION:CONTEXT:BEGIN -->
Chrome cannot screenshot a whole page by itself (TASK-17). Open questions: where the extension lives, how captures reach the library, and how it captures. The app is local, offline and single-owner; the owner installs the extension unpacked. Chrome facts (current docs): the debugger permission warns "Access the page debugger backend" and "Read and change all your data on all websites", shows a "started debugging this browser" bar during use and stops if DevTools opens; captureVisibleTab needs only activeTab but is limited to 2 calls per second; native messaging warns "Communicate with cooperating native applications", finds its host through HKCU\Software\Google\Chrome\NativeMessagingHosts, and needs the exact extension ID; since Chrome 137 --load-extension is gone and unpacked extensions need Developer mode on.
Prototype (prototypes/chrome-full-page, installed Chrome 158, headless): both methods captured a 300-row page with lazy images, fixed header and footer and sticky bars correctly at scale 1, 1.25 and 1.5 and with browser zoom; up to 1873x36979 px. On a 24,600 px page: debugger about 10-12 s, scroll and stitch about 22-36 s. Inner scrolling panels are only detected.
<!-- SECTION:CONTEXT:END -->

## Decision

<!-- SECTION:DECISION:BEGIN -->
- Keep the extension in this repo (browser-extension/chrome/): it changes together with the host protocol, the installer and the user guide.
- Capture with chrome.debugger Page.captureScreenshot (captureBeyondViewport) in tiles of about 4096 device pixels, after scrolling once for lazy content, making sticky elements relative and showing fixed top and bottom elements only in the first and last tile; restore the page afterwards.
- Hand captures to the library through native messaging: Chrome starts the app exe in a host mode, which stitches the tiles in Rust, saves with a browser-page source (URL, title) and notifies the running app. Fall back to downloading a PNG when the host is missing.
<!-- SECTION:DECISION:END -->

## Consequences

<!-- SECTION:CONSEQUENCES:BEGIN -->
Install warnings for debugger and native messaging; a debugging bar during each capture, which also shortens the window by about 56 px for height-based layouts; fails while DevTools is open on the tab. Fully offline, no store. The NSIS installer registers the host per user (no admin); Edge needs its own key. main.rs needs a native-host branch before the Tauri builder and single-instance plugin. A height limit like the 30,000 px of scrolling capture is needed.
<!-- SECTION:CONSEQUENCES:END -->

## Alternatives

<!-- SECTION:ALTERNATIVES:BEGIN -->
Own repo (only pays off for separate publishing). Download only (no library, no metadata; kept as fallback). Watched folder (downloads only below Downloads, needs a watcher). Local HTTP server (any website could post to it). Scroll and stitch with captureVisibleTab (least privilege but 2-3x slower, visible scrolling, fragile with changing content; fallback if the debugger warnings are unacceptable). Chrome Web Store (fee, review, account).
<!-- SECTION:ALTERNATIVES:END -->

