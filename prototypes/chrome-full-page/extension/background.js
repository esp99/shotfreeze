// Full-page capture prototype (TASK-17). A click on the toolbar button captures the current tab.
// Two capture methods are built in so they can be compared (right-click the button to switch):
//   stitch   - scroll the page and join chrome.tabs.captureVisibleTab pictures
//   debugger - Page.captureScreenshot with captureBeyondViewport through chrome.debugger

// captureVisibleTab allows 2 calls per second (MAX_CAPTURE_VISIBLE_TAB_CALLS_PER_SECOND).
const MIN_MS_BETWEEN_SHOTS = 550;
// Debugger method: height of one screenshot in device pixels, kept well below the 16384 px
// graphics texture limit.
const DEBUGGER_TILE_HEIGHT = 4096;
// Canvas limits in Chrome: 65535 px per side and 16384 x 16384 px in total.
const MAX_CANVAS_SIDE = 65535;
const MAX_CANVAS_AREA = 16384 * 16384;

const METHODS = { stitch: "Scroll and stitch", debugger: "Exact (debugger)" };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function currentMethod() {
  const { method } = await chrome.storage.local.get({ method: "stitch" });
  return method;
}

chrome.runtime.onInstalled.addListener(async () => {
  const method = await currentMethod();
  for (const [id, title] of Object.entries(METHODS)) {
    chrome.contextMenus.create({ id, title, type: "radio", checked: id === method, contexts: ["action"] });
  }
});
chrome.contextMenus.onClicked.addListener((info) => {
  chrome.storage.local.set({ method: info.menuItemId });
});

let busy = false;
chrome.action.onClicked.addListener(async (tab) => {
  if (busy) return;
  busy = true;
  const started = Date.now();
  let result;
  try {
    await chrome.action.setBadgeText({ text: "..." });
    const method = await currentMethod();
    result = { ok: true, method, ...(await captureFullPage(tab, method)) };
    // Pages that scroll inside a panel (web mail, chat, some docs) are not handled yet.
    await chrome.action.setBadgeText({ text: result.innerScroller ? "part" : "" });
    await chrome.action.setTitle({
      title: result.innerScroller ? "Saved the visible part only: this page scrolls inside a panel" : "Capture the full page",
    });
  } catch (error) {
    result = { ok: false, error: String(error?.message ?? error) };
    await chrome.action.setBadgeText({ text: "!" });
    await chrome.action.setTitle({ title: `Capture failed: ${result.error}` });
  } finally {
    busy = false;
  }
  result.ms = Date.now() - started;
  await chrome.storage.local.set({ lastResult: result });
});

async function captureFullPage(tab, method) {
  const target = { tabId: tab.id };
  // All page calls run in the extension's isolated world, where page.js leaves its functions.
  const inPage = async (name, ...args) => {
    const [{ result }] = await chrome.scripting.executeScript({
      target,
      func: (name, args) => globalThis.snapshotFullPage[name](...args),
      args: [name, args],
    });
    return result;
  };

  await chrome.scripting.executeScript({ target, files: ["page.js"] });
  try {
    // Attach first: the "started debugging this browser" bar shrinks the page.
    if (method === "debugger") {
      await chrome.debugger.attach(target, "1.3");
      await sleep(300);
    }
    const page = await inPage("prepare");
    const size = method === "debugger" ? await shootWithDebugger(target, page, inPage) : await shootByScrolling(tab, page, inPage);
    const { url } = await toOffscreen({ op: "finish", height: size.height });
    await download(url, page.title);
    return { ...size, scale: page.scale, innerScroller: page.innerScroller, pendingImages: page.pendingImages };
  } finally {
    if (method === "debugger") await chrome.debugger.detach(target).catch(() => {});
    await inPage("restore").catch((error) => console.warn("Could not restore the page", error));
    await chrome.offscreen.closeDocument().catch(() => {});
  }
}

async function shootByScrolling(tab, page, inPage) {
  const width = Math.floor(page.viewWidth * page.scale);
  // Rounded up; finish() crops the rows no screenshot reached.
  const height = Math.ceil(page.pageHeight * page.scale);
  const viewHeight = Math.ceil(page.viewHeight * page.scale); // without a horizontal scroll bar
  await startStitch(width, height);
  let covered = 0; // rows of the picture already filled, in device pixels
  let lastShot = 0;
  let tiles = 0;
  while (covered < height) {
    const { scrollY, atEnd } = await inPage("showPart", covered / page.scale, covered === 0, false);
    await sleep(Math.max(0, lastShot + MIN_MS_BETWEEN_SHOTS - Date.now()));
    // captureVisibleTab takes whatever tab is in front, so never shoot after a tab switch.
    const now = await chrome.tabs.get(tab.id);
    if (!now.active) throw new Error("The tab was switched during the capture");
    lastShot = Date.now();
    const dataUrl = await chrome.tabs.captureVisibleTab(now.windowId, { format: "png" });
    // Chrome snaps scroll positions to device pixels, so rounding is exact.
    const top = Math.round(scrollY * page.scale);
    if (top > covered) throw new Error("The page grew or moved during the capture");
    const sourceY = covered - top;
    const { rows } = await toOffscreen({ op: "tile", dataUrl, sourceY, y: covered, height: viewHeight - sourceY });
    covered += rows;
    tiles += 1;
    if (atEnd) break;
  }
  return { width, height: covered, tiles };
}

async function shootWithDebugger(target, page, inPage) {
  const width = Math.floor(page.viewWidth * page.scale);
  const height = Math.floor(page.pageHeight * page.scale);
  await startStitch(width, height);
  // The clip is measured in pixels at 100 % browser zoom, not in the page's CSS pixels.
  const zoom = await chrome.tabs.getZoom(target.tabId);
  // CSS pixels per tile: a multiple of 20 so that tiles start on whole device pixels at
  // the usual scales.
  const step = Math.floor(DEBUGGER_TILE_HEIGHT / page.scale / 20) * 20;
  let covered = 0;
  let tiles = 0;
  for (let y = 0; covered < height; y += step) {
    const cssHeight = Math.min(step, page.pageHeight - y);
    const isLast = y + step >= page.pageHeight;
    // Fixed elements stay where they are in the window, even in a screenshot beyond it.
    // Scrolling to the end puts fixed footers at the end of the page for the last tile.
    await inPage("showPart", isLast ? page.pageHeight : y, y === 0, isLast);
    const { data } = await chrome.debugger.sendCommand(target, "Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: y * zoom, width: page.viewWidth * zoom, height: cssHeight * zoom, scale: 1 },
    });
    const top = Math.round(y * page.scale);
    const { rows } = await toOffscreen({
      op: "tile",
      dataUrl: `data:image/png;base64,${data}`,
      sourceY: covered - top,
      y: covered,
      height: height - covered,
    });
    covered += rows;
    tiles += 1;
    if (isLast) break;
  }
  return { width, height: covered, tiles };
}

async function startStitch(width, height) {
  if (width > MAX_CANVAS_SIDE || height > MAX_CANVAS_SIDE || width * height > MAX_CANVAS_AREA) {
    throw new Error(`The page is too large for one picture (${width} x ${height} px)`);
  }
  if (!(await chrome.offscreen.hasDocument())) {
    await chrome.offscreen.createDocument({
      url: "offscreen.html",
      reasons: ["BLOBS"],
      justification: "Join the screenshots and hold the finished PNG until it is saved.",
    });
  }
  await toOffscreen({ op: "start", width, height });
}

async function toOffscreen(message) {
  const reply = await chrome.runtime.sendMessage(message);
  if (reply?.error) throw new Error(reply.error);
  return reply;
}

/** Saves the PNG and waits until Chrome has written it: the blob URL dies with the offscreen page. */
async function download(url, title) {
  const name = title.replace(/[^\p{L}\p{N} _-]+/gu, " ").trim().slice(0, 80) || "page";
  const id = await chrome.downloads.download({ url, filename: `${name}.png`, saveAs: false });
  for (;;) {
    const [item] = await chrome.downloads.search({ id });
    if (item?.state === "complete") return;
    if (!item || item.state === "interrupted") throw new Error(`Download failed: ${item?.error}`);
    await sleep(100);
  }
}
