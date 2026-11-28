#!/usr/bin/env node
// Screenshots of every glasses screen, painted by the real renderer, into docs/media/hud-*.png.
//   npm run shots
import { mkdirSync } from "node:fs";
import { access } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";
import { createServer } from "vite";

const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.resolve(here, "../../../docs/media");
mkdirSync(out, { recursive: true });
const chromePath = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = await access(chromePath).then(() => chromePath).catch(() => undefined);
const server = await createServer({ root: path.resolve(here, ".."), server: { host: "127.0.0.1", port: 0 }, logLevel: "error" });
await server.listen();
const expected = [
  "counter-now", "counter-course", "counter-guest", "counter-allergy", "messages", "message-confirm",
  "note-confirm", "notes", "coach-steps", "coach-glossary", "floor-now", "floor-table", "floor-dish",
  "floor-allergy", "floor-words",
];
let browser;
try {
  browser = await chromium.launch({ executablePath, headless: true });
  const page = await browser.newPage({ deviceScaleFactor: 2 });
  await page.goto(`${server.resolvedUrls.local[0]}shots.html`);
  await page.waitForSelector("body[data-ready='1']");
  const names = await page.locator("canvas").evaluateAll((nodes) => nodes.map((node) => node.id));
  if (names.length !== expected.length || expected.some((name) => !names.includes(name))) {
    throw new Error(`Unexpected screenshot set: ${names.join(", ")}`);
  }
  for (const name of names) {
    await page.locator(`#${name}`).screenshot({ path: path.join(out, `hud-${name}.png`) });
  }
  console.log(`${names.length} screens -> ${path.relative(process.cwd(), out)}`);
} finally {
  await browser?.close();
  await server.close();
}
