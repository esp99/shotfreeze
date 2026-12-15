// Joins the screenshots on a canvas. A service worker has no URL.createObjectURL, so the
// finished PNG also has to live in this hidden page until the download is done.
let canvas;
let context;

const operations = {
  start({ width, height }) {
    canvas = new OffscreenCanvas(width, height);
    context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the canvas");
  },
  /** Copies up to `height` rows from `sourceY` on to row `y` and returns how many it copied. */
  async tile({ dataUrl, sourceY, y, height }) {
    const blob = await (await fetch(dataUrl)).blob();
    const image = await createImageBitmap(blob);
    const rows = Math.min(height, image.height - sourceY, canvas.height - y);
    if (rows <= 0) throw new Error("A screenshot did not reach the next part of the page");
    // Drawn 1:1, never scaled: a wrong scale should be visible, not hidden by resampling.
    context.drawImage(image, 0, sourceY, canvas.width, rows, 0, y, canvas.width, rows);
    image.close();
    return { rows };
  },
  /** `height` crops rows that no screenshot reached (less than a device pixel of page). */
  async finish({ height }) {
    if (height < canvas.height) {
      const cropped = new OffscreenCanvas(canvas.width, height);
      cropped.getContext("2d").drawImage(canvas, 0, 0);
      canvas = cropped;
    }
    const blob = await canvas.convertToBlob({ type: "image/png" });
    return { url: URL.createObjectURL(blob), bytes: blob.size };
  },
};

chrome.runtime.onMessage.addListener((message, _sender, reply) => {
  (async () => operations[message.op](message))().then(
    (result) => reply(result ?? {}),
    (error) => reply({ error: String(error?.message ?? error) }),
  );
  return true; // the reply comes later
});
