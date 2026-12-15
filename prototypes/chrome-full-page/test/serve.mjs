// Serves the test page on http://localhost:8317 and draws its images, 300 ms late each.
import { createServer } from "node:http";
import { readFileSync } from "node:fs";

export const PORT = 8317;
export const server = createServer((request, response) => {
  const image = request.url.match(/^\/img\/(\d+)\.svg$/);
  if (image) {
    const n = Number(image[1]);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="60" height="60"><rect width="60" height="60" fill="rgb(${n % 256},200,60)"/></svg>`;
    setTimeout(() => response.writeHead(200, { "content-type": "image/svg+xml", "cache-control": "no-store" }).end(svg), 300);
  } else if (new URL(request.url, "http://x").pathname === "/") {
    response.writeHead(200, { "content-type": "text/html" }).end(readFileSync(new URL("long-page.html", import.meta.url)));
  } else response.writeHead(404).end();
}).listen(PORT, "127.0.0.1", () => console.log(`http://localhost:${PORT}/`));
