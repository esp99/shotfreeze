// Runs inside the captured page (isolated world: the page's own scripts cannot see it).
globalThis.snapshotFullPage ??= (() => {
  const MAX_PRELOAD_STEPS = 100; // stops pages that keep growing while scrolled
  const PRELOAD_STEP_MS = 120;
  const IMAGE_TIMEOUT_MS = 8000;

  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  // Two frames: the first applies a change, the second follows its painting. The timer is
  // for tabs that stop drawing frames.
  const painted = () =>
    Promise.race([new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))), sleep(500)]);
  const root = () => document.scrollingElement ?? document.documentElement;
  const scrollTo = (top) => window.scrollTo({ left: 0, top, behavior: "instant" });

  let originalScroll = null;
  let changed = []; // [element, its original style attribute]
  let pinned = []; // fixed elements: { element, atBottom }

  function remember(element) {
    if (!changed.some(([known]) => known === element)) changed.push([element, element.getAttribute("style")]);
  }

  function setStyles(element, styles) {
    remember(element);
    for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important");
  }

  /** Every element, including those in shadow roots. */
  function* allElements(scope) {
    for (const element of scope.querySelectorAll("*")) {
      yield element;
      const shadow = element instanceof HTMLElement ? chrome.dom.openOrClosedShadowRoot(element) : null;
      if (shadow) yield* allElements(shadow);
    }
  }

  /** Scrolls through the page once so that lazy content loads, then waits for the images. */
  async function loadLazyContent() {
    for (let step = 0; step < MAX_PRELOAD_STEPS; step++) {
      const before = window.scrollY;
      window.scrollBy({ top: window.innerHeight * 0.8, behavior: "instant" });
      await sleep(PRELOAD_STEP_MS);
      if (window.scrollY === before) break;
    }
    const pending = () => [...document.images].filter((image) => !image.complete && image.getClientRects().length);
    const deadline = Date.now() + IMAGE_TIMEOUT_MS;
    while (pending().length && Date.now() < deadline) await sleep(100);
    return pending().length;
  }

  /** Puts sticky elements back in the flow and collects fixed ones. */
  function releasePinnedElements() {
    for (const element of allElements(document)) {
      const { position, display } = getComputedStyle(element);
      if (display === "none") continue;
      if (position === "sticky") {
        // `relative` without offsets keeps the space and stays the parent of absolute children.
        setStyles(element, { position: "relative", inset: "auto" });
      } else if (position === "fixed") {
        const box = element.getBoundingClientRect();
        pinned.push({ element, atBottom: box.top + box.height / 2 > window.innerHeight / 2 });
      }
    }
  }

  /** Headers belong to the first screen, footers and cookie bars to the last one. */
  function showPinned(isFirst, isLast) {
    for (const { element, atBottom } of pinned) {
      const show = atBottom ? isLast : isFirst;
      remember(element);
      if (show) element.style.removeProperty("visibility");
      else setStyles(element, { visibility: "hidden", transition: "none" });
    }
  }

  function hasInnerScroller() {
    if (root().scrollHeight > window.innerHeight + 1) return false;
    for (const element of allElements(document)) {
      const large = element.clientHeight > window.innerHeight / 2 && element.clientWidth > window.innerWidth / 2;
      if (large && element.scrollHeight > element.clientHeight + 50 && /auto|scroll/.test(getComputedStyle(element).overflowY)) return true;
    }
    return false;
  }

  return {
    async prepare() {
      originalScroll = { left: window.scrollX, top: window.scrollY };
      const pendingImages = await loadLazyContent();
      scrollTo(0);
      await painted();
      releasePinnedElements();
      await painted();
      return {
        title: document.title,
        scale: window.devicePixelRatio,
        // Without the scroll bars.
        viewWidth: document.documentElement.clientWidth,
        viewHeight: document.documentElement.clientHeight,
        pageHeight: root().scrollHeight,
        innerScroller: hasInnerScroller(),
        pendingImages,
      };
    },
    /**
     * Scrolls to a part of the page, shows the fixed elements that belong there, and returns
     * the position Chrome really used and whether the page cannot scroll further.
     */
    async showPart(top, isFirst, isLast) {
      scrollTo(Math.floor(top));
      const atEnd = window.scrollY + document.documentElement.clientHeight >= root().scrollHeight - 1;
      showPinned(isFirst, isLast || atEnd);
      await painted();
      return { scrollY: window.scrollY, atEnd };
    },
    restore() {
      for (const [element, style] of changed) {
        if (style === null) {
          // Chrome 158 can leave style="" behind after a call when the style was changed
          // through element.style; another call removes it.
          for (let tries = 0; tries < 3 && element.hasAttribute("style"); tries++) element.removeAttribute("style");
        }
        else element.setAttribute("style", style);
      }
      changed = [];
      pinned = [];
      if (originalScroll) window.scrollTo({ ...originalScroll, behavior: "instant" });
      originalScroll = null;
    },
  };
})();
