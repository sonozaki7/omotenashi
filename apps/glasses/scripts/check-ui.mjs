#!/usr/bin/env node
// Exercise the built device app without contacting Telegram, a microphone or a native host.
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { chromium } from "playwright";
import { preview } from "vite";
import { waiterFloor } from "../../../shared/sample.ts";

const server = await preview({ root: resolve("."), build: { outDir: "dist-even" }, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({ executablePath: existsSync(chrome) ? chrome : undefined });
try {
  const base = server.resolvedUrls.local[0];
  const floor = waiterFloor(Date.now());
  const errors = [];
  for (const [telegram, label] of [["configured", "Telegram configured"], ["unlinked", "Cloud · No Telegram"], ["dry-run", "Cloud · No Telegram"]]) {
    const page = await browser.newPage();
    page.on("pageerror", error => errors.push(error.message));
    await page.route("https://omotenashi-api.qolso.com/api/**", route => route.fulfill({ json: { floor, version: "1", connection: { telegram } } }));
    for (const width of [320, 375, 390, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(`${base}?room=CHECK`);
      await page.waitForFunction(expected => document.querySelector("#link")?.textContent === expected, label);
      assert.equal(await page.locator("#customer-access").evaluate(node => node.open), false, "Practice never requires opening account setup");
      assert.equal(await page.locator("#hud").isVisible(), true, "First-time visitors see the app immediately");
      await page.locator("#customer-access > summary").focus();
      await page.keyboard.press("Enter");
      assert.equal(await page.locator("#customer-access").evaluate(node => node.open), true, "Optional account setup opens from the keyboard");
      await page.keyboard.press("Enter");
      await page.locator("details.connect").evaluate(node => { node.open = true; });
      assert.equal(await page.locator("#room-input").getAttribute("type"), "password", "shared access codes stay masked");
      assert.match(await page.locator("#connection-warning").textContent(), /real Telegram messages.*stored on the server/);
      const failures = await page.evaluate(() => {
        const failures = [];
        if (document.documentElement.scrollWidth > innerWidth) failures.push("page overflow");
        for (const parent of document.querySelectorAll(".top, .card")) {
          const bounds = parent.getBoundingClientRect();
          for (const child of parent.querySelectorAll("button, input, p, canvas")) {
            if (!child.getClientRects().length) continue; // Closed disclosures have no painted descendants.
            const box = child.getBoundingClientRect();
            if (box.left < bounds.left - 1 || box.right > bounds.right + 1) failures.push(child.id || child.tagName);
          }
        }
        return failures;
      });
      assert.deepEqual(failures, [], `${telegram}: ${width}px containment`);
      assert.equal(await page.locator("#link").getAttribute("role"), "status");
      await page.locator("#say-input").focus();
      await page.keyboard.type("note table 4 seat 2 prefers dressing on the side");
      await page.keyboard.press("Enter");
      assert.match(await page.locator("#hud").getAttribute("aria-label"), /dressing on the side/i);
      assert.equal(await page.locator("#say-input").inputValue(), "");
      if (telegram === "unlinked" && width === 320) await page.screenshot({ path: "/tmp/omotenashi-cloud-status-320.png" });
    }
    await page.close();
  }
  const explicit = await browser.newPage();
  await explicit.goto(`${base}?account=1`);
  assert.equal(await explicit.locator("#customer-access").evaluate(node => node.open), true, "Explicit account links open account setup");
  await explicit.close();
  assert.deepEqual(errors, []);
  console.log("Device UI: 3 connection states × 6 widths; containment, accessible status and typed-note flow passed.");
} finally {
  await browser.close();
  await new Promise(resolve => server.httpServer.close(resolve));
}
