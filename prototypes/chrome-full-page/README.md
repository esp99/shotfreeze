# Chrome full-page capture: prototype (TASK-17)

A plain Manifest V3 extension, no build step. A click on its toolbar button saves the whole
page of the current tab as one PNG in the Downloads folder. Nothing is sent anywhere.

Two capture methods are built in so they can be compared. Right-click the toolbar button to
switch:

- **Scroll and stitch** (default): scrolls the page and joins `chrome.tabs.captureVisibleTab`
  pictures. Needs only `activeTab`, but Chrome allows two pictures per second.
- **Exact (debugger)**: `Page.captureScreenshot` with `captureBeyondViewport` through
  `chrome.debugger`, in tiles of 4096 device pixels. Faster, but Chrome shows a "started
  debugging this browser" bar while it runs.

Both methods first scroll through the page once so that lazy images load, wait for images,
put sticky elements back in the flow, and show fixed headers only at the top of the picture
and fixed footers only at the bottom. Afterwards the page is put back as it was.

## Try it by hand

1. Open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked**, and pick
   the `extension` folder. The ID is always `bpjdiigemfmkkpochglahmgncgokpcom` (fixed by the
   `key` in `manifest.json`).
2. Pin the extension, open a long page, and click its button. The badge shows `...` while it
   works and `!` on failure (hover for the reason).
3. For the test page: `node test/serve.mjs`, then open <http://localhost:8317/>. Options:
   `?rows=300` (number of rows), `?inner=1` (the page scrolls inside a panel instead).

`file://` pages also need **Allow access to file URLs** on the extension's details page.

## Automated test

`node test/run.mjs <scratch folder> [method=stitch|debugger] [scale=1.5] [zoom=1.25] [query=inner=1] [headed]`

Starts the installed Chrome headless with a fresh profile in the scratch folder, loads the
extension with `Extensions.loadUnpacked` over `--remote-debugging-pipe` (no debugging port,
no prompt), opens the test page, clicks the button with `Extensions.triggerAction` (which
grants `activeTab` like a real click), and prints the result and the PNG path. Then:

`python test/check.py <png> [device pixels per CSS pixel] [rows]`

reads the bar code in every row and reports whether all rows are there once and in order,
the distances between rows, the images, and where the header, sections and footer ended up.

## Hand-over to the app (not built here)

The recommendation (see `docs/decisions/3-chrome-full-page-capture.md`) is native messaging: the extension calls
`chrome.runtime.connectNative("local.snapshotmanager.chrome")` and sends the tiles; the app's
executable, started by Chrome with the extension origin as its first argument, stitches them
and saves the capture through `CaptureLibrary::save_capture`. Chrome finds the host through a
per-user registry value that the installer would write (not done by this prototype):

    HKCU\Software\Google\Chrome\NativeMessagingHosts\local.snapshotmanager.chrome
      (Default) = C:\...\Shotfreeze\chrome-host.json

    chrome-host.json:
    { "name": "local.snapshotmanager.chrome", "description": "Shotfreeze",
      "path": "shotfreeze.exe", "type": "stdio",
      "allowed_origins": ["chrome-extension://bpjdiigemfmkkpochglahmgncgokpcom/"] }

Messages are JSON with a 32-bit length prefix; Chrome to host at most 64 MiB each, host to
Chrome at most 1 MB.
