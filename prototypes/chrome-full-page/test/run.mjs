// Runs the extension in the installed Chrome with a throw-away profile, over the DevTools pipe.
// Usage: node run.mjs <scratch folder> [method=stitch] [scale=1] [zoom=1] [query=] [headed]
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { PORT, server } from "./serve.mjs";

const CHROME = process.env.CHROME ?? "C:/Program Files (x86)/Google/Chrome/Application/chrome.exe";
const scratch = path.resolve(process.argv[2]);
const options = { method: "stitch", scale: "1", zoom: "1", query: "" };
for (const argument of process.argv.slice(3)) {
  const [name, ...value] = argument.split("=");
  options[name] = value.join("=") || true;
}
mkdirSync(scratch, { recursive: true });
const profile = mkdtempSync(path.join(scratch, "profile-"));
const downloads = mkdtempSync(path.join(scratch, "out-"));

const chrome = spawn(CHROME, [
  "--remote-debugging-pipe", "--enable-unsafe-extension-debugging", `--user-data-dir=${profile}`,
  "--no-first-run", "--no-default-browser-check", "--window-size=1280,900",
  `--force-device-scale-factor=${options.scale}`, ...(options.headed ? [] : ["--headless=new"]), "about:blank",
], { stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] });
const killChrome = () => {
  // Ends Chrome and all its helper processes (they keep the pipe open otherwise).
  if (chrome.exitCode === null) spawn("taskkill", ["/pid", String(chrome.pid), "/t", "/f"], { stdio: "ignore" });
  for (const stream of chrome.stdio) stream?.destroy();
};
setTimeout(() => { console.error("FAILED: gave up after 3 minutes"); killChrome(); process.exit(2); }, 180_000).unref();

let nextId = 1;
let buffer = "";
const waiting = new Map();
chrome.stdio[4].on("data", (chunk) => {
  buffer += chunk;
  const messages = buffer.split("\0");
  buffer = messages.pop();
  for (const text of messages) {
    const message = JSON.parse(text);
    if (message.method === "Runtime.consoleAPICalled") console.log("console:", message.params.args.map((a) => a.value ?? a.description).join(" "));
    const call = waiting.get(message.id);
    if (!call) continue;
    waiting.delete(message.id);
    message.error ? call.reject(new Error(`${call.method}: ${message.error.message}`)) : call.resolve(message.result);
  }
});
const send = (method, params = {}, sessionId) => new Promise((resolve, reject) => {
  if (options.verbose) console.log(">", method);
  const id = nextId++;
  waiting.set(id, { resolve, reject, method });
  chrome.stdio[3].write(JSON.stringify({ id, method, params, sessionId }) + "\0");
});
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

try {
  console.log((await send("Browser.getVersion")).product, JSON.stringify(options));
  await send("Browser.setDownloadBehavior", { behavior: "allow", downloadPath: downloads });
  const { id } = await send("Extensions.loadUnpacked", { path: fileURLToPath(new URL("../extension", import.meta.url)).replace(/\\$/, "") });
  console.log("extension", id);
  const { targetId } = await send("Target.createTarget", { url: `http://localhost:${PORT}/?${options.query}` });
  const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
  // triggerAction wants the tab, which is a separate target that holds the page.
  let tab;
  for (let i = 0; i < 50 && !tab; i++) {
    const tabs = (await send("Target.getTargets", { filter: [{ type: "tab" }] })).targetInfos;
    tab = tabs.find((t) => t.url.includes(String(PORT)));
    if (!tab) await sleep(200);
  }
  if (!tab) throw new Error("The test page's tab was not found");
  const evaluate = async (expression, session = sessionId) => {
    const { result, exceptionDetails } = await send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }, session);
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text);
    return result.value;
  };
  for (let i = 0; i < 50 && (await evaluate("document.readyState")) !== "complete"; i++) await sleep(200);
  let worker;
  for (let i = 0; i < 50 && !worker; i++) {
    worker = (await send("Target.getTargets")).targetInfos.find((t) => t.type === "service_worker" && t.url.includes(id));
    if (!worker) await sleep(200);
  }
  if (!worker) throw new Error("The extension's service worker did not start");
  const { sessionId: workerSession } = await send("Target.attachToTarget", { targetId: worker.targetId, flatten: true });
  await send("Runtime.enable", {}, workerSession);
  // The worker can be found before its script has run.
  for (let i = 0; i < 50 && !(await evaluate(`typeof chrome === "object" && !!chrome.storage`, workerSession)); i++) await sleep(200);
  await send("Runtime.enable", {}, sessionId);
  await evaluate(`chrome.storage.local.set({ method: "${options.method}" })`, workerSession);
  const { method } = await evaluate(`chrome.storage.local.get("method")`, workerSession);
  if (method !== options.method) throw new Error(`The method was not stored (${method})`);
  if (options.zoom !== "1") {
    await evaluate(`chrome.tabs.query({}).then(t => Promise.all(t.map(x => chrome.tabs.setZoom(x.id, ${options.zoom}))))`, workerSession);
    await sleep(500);
  }
  await evaluate("window.scrollTo(0, 500)");
  const pageState = `JSON.stringify({ inner: [innerWidth, innerHeight], dpr: devicePixelRatio, scrollY, styles: document.querySelectorAll("[style]").length })`;
  const before = await evaluate(pageState);
  // Same as a click on the toolbar button, including the activeTab grant.
  await send("Extensions.triggerAction", { id, targetId: tab.targetId });
  let result;
  for (let i = 0; i < 600 && !result; i++) {
    await sleep(200);
    result = (await evaluate(`chrome.storage.local.get("lastResult")`, workerSession)).lastResult;
  }
  await sleep(500);
  const after = await evaluate(pageState);
  console.log(JSON.stringify(result), "\npage", before, before === after ? "(restored)" : `-> ${after}`);
  for (const file of readdirSync(downloads).filter((name) => name.endsWith(".png"))) console.log(path.join(downloads, file));
} catch (error) {
  console.error("FAILED", error.message);
  process.exitCode = 1;
} finally {
  await Promise.race([send("Browser.close").catch(() => {}), sleep(3000)]);
  killChrome();
  server.close();
  server.closeAllConnections();
}
