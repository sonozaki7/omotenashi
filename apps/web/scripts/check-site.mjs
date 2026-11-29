#!/usr/bin/env node
// After npm --prefix apps/web run build, check the built site (not the dev server):
//   node apps/web/scripts/check-site.mjs [screenshot-dir]
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "../../glasses/node_modules/playwright/index.mjs";
import { preview } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = resolve(process.argv[2] ?? join(tmpdir(), "omotenashi-site-check"));
await mkdir(out, { recursive: true });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
const targetUrl = process.env.OMOTENASHI_CHECK_URL;
const server = targetUrl ? undefined : await preview({ root, logLevel: "error", preview: { host: "127.0.0.1", port: 0 } });
let browser;

try {
  browser = await chromium.launch({ executablePath });
  const url = targetUrl ? new URL(targetUrl).href : server.resolvedUrls.local[0];
  const errors = [];
  const page = await browser.newPage();
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  page.on("response", (res) => { if (res.status() >= 400) errors.push(`${res.status()} ${res.url()}`); });
  page.on("request", (req) => {
    if (req.url().startsWith("http") && !req.url().startsWith(url)) errors.push(`Unexpected external request: ${req.url()}`);
  });
  await page.addInitScript(() => {
    // Exercise failed mic permission without requesting real audio or browser consent.
    window.SpeechRecognition = class {
      start() { queueMicrotask(() => this.onerror?.()); }
      abort() { this.onend?.(); }
    };
  });
  const shots = new Set([390, 1280]);
  const widths = [320, 375, 390, 768, 1024, 1280, 1440];
  for (const colorScheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme, reducedMotion: "reduce" });
    for (const width of widths) {
      await page.setViewportSize({ width, height: width < 600 ? 844 : 900 });
      await page.goto(url);
      await page.waitForFunction(() => document.querySelector("#hud-canvas")?.getAttribute("aria-label") !== "Practice service display");
      await page.evaluate(() => document.fonts.ready);
      const failures = await page.evaluate(async () => {
        const failures = [];
        for (const name of document.querySelectorAll('a[href^="#"]')) {
          if (!document.getElementById(name.hash.slice(1))) failures.push(`Broken anchor: ${name.hash}`);
        }
        const details = [...document.querySelectorAll(".disclosure, .practice-drawer, .source-details, .say")];
        for (const node of details) node.open = true;
        await Promise.all([...document.images].map((img) => {
          img.loading = "eager";
          return img.decode().catch(() => failures.push(`Image failed: ${img.src}`));
        }));
        const { clientWidth, scrollWidth } = document.documentElement;
        if (scrollWidth > clientWidth) failures.push(`Page overflows: ${scrollWidth} > ${clientWidth}`);
        for (const panel of document.querySelectorAll(".nav, .hero-copy, .hero-art, .story-copy, .story figure, .table-art, .moment, .connector, .disclosure, .gallery, .legend, .practice-drawer, .practice-drawer > summary, .practice-intro, .sim, .orientation, .table-map li, .control-deck, .say-form, .proof, .video, .plan, .install-copy, .qr-card, .safety-note, .foot")) {
          const { left, right } = panel.getBoundingClientRect();
          for (const child of panel.querySelectorAll("button, input, select, summary, a, img, canvas, h1, h2, h3, li, p, span, figcaption")) {
            // The drawn rod deliberately overhangs the curtain by 1%; screen-reader text is 1 px wide.
            if (!child.getClientRects().length || child.matches(".noren-rod, .sr-only, .sr-only *")) continue;
            const range = document.createRange();
            range.selectNodeContents(child);
            for (const rect of [child.getBoundingClientRect(), ...range.getClientRects()]) {
              if (rect.left < left - 1 || rect.right > right + 1) failures.push(`${panel.className}: ${child.textContent?.slice(0, 48) || child.nodeName}`);
            }
          }
        }
        for (const node of details) node.open = false;
        return failures;
      });
      assert.deepEqual(failures, [], `${width}px ${colorScheme} layout`);
      if (shots.has(width)) {
        // Let Chromium paint after closing the extra disclosure panels.
        await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))));
        await page.screenshot({ path: join(out, `${width}-${colorScheme}-top.png`) });
        await page.screenshot({ path: join(out, `${width}-${colorScheme}.png`), fullPage: true });
      }
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  const liveVideo = page.locator('video[aria-label="Real Telegram acknowledgement and reply"]');
  await liveVideo.evaluate(video => { video.preload = "metadata"; video.load(); });
  await page.waitForFunction(() => document.querySelector('video[aria-label="Real Telegram acknowledgement and reply"]')?.readyState >= 1);
  const liveMetadata = await liveVideo.evaluate(video => ({ duration: video.duration, width: video.videoWidth, height: video.videoHeight }));
  assert.ok(liveMetadata.duration >= 40 && liveMetadata.duration < 50, "separate live evidence recording decodes");
  assert.equal(liveMetadata.width, 1800);
  assert.equal(liveMetadata.height, 1080);
  await page.locator("#integrations").screenshot({ path: join(out, "connected-evidence-390.png") });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.locator("#integrations").screenshot({ path: join(out, "connected-evidence-1280.png") });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.clock.install();
  await page.goto(url);
  await page.keyboard.press("Tab");
  assert.equal(await page.evaluate(() => document.activeElement?.textContent), "Skip to content");
  await page.locator(".practice-drawer > summary").focus();
  await page.keyboard.press("Enter");
  assert.equal(await page.locator(".practice-drawer").getAttribute("open"), "", "keyboard-accessible practice drawer opens");
  const hud = page.locator("#hud-canvas");
  const lens = page.locator("#lens");
  assert.equal(await page.locator("#coach").getAttribute("aria-pressed"), "true");
  assert.equal(await page.locator(".table-map li").count(), 8);
  await page.locator('[data-guide="guest"]').click();
  assert.match(await hud.getAttribute("aria-label"), /Dana/i);
  assert.match(await page.locator("#selection").textContent(), /table 4, seat 2/i);
  await page.locator("#variation").selectOption("regular");
  await page.locator('[data-guide="guest"]').click();
  assert.match(await hud.getAttribute("aria-label"), /Emi/i);
  await page.locator("#variation").selectOption("walk-in");
  await page.locator('[data-guide="guest"]').click();
  assert.match(await page.locator("#selection").textContent(), /table 3, seat 1/i);
  assert.doesNotMatch(await hud.getAttribute("aria-label"), /Dana|Emi/i);
  await page.locator("#variation").selectOption("first-shift");
  await page.locator('[data-guide="dish"]').click();
  assert.match(await hud.getAttribute("aria-label"), /menu/i);
  // Navigate the actual ring: Salmon is the thirteenth item in the sample menu.
  const ring = (name) => page.getByRole("button", { name, exact: true }).click();
  for (let i = 0; i < 12; i++) await ring("Swipe down");
  await ring("Tap to select");
  assert.match(await hud.getAttribute("aria-label"), /Grilled salmon plate/i);
  await ring("Tap to select"); // Dish actions
  assert.match(await hud.getAttribute("aria-label"), /Add to order/i);
  await ring("Tap to select");
  assert.match(await hud.getAttribute("aria-label"), /Pick a seat.*Seat 1/i);
  await ring("Tap to select");
  assert.match(await hud.getAttribute("aria-label"), /Salmon added to draft/i);
  await page.getByRole("button", { name: /Back/ }).click();
  assert.match(await hud.getAttribute("aria-label"), /S1 Salmon - draft/i);
  assert.doesNotMatch(await hud.getAttribute("aria-label"), /S1 Salmon - firing/i);
  // Return to the first table action, then explicitly send the reviewed draft.
  for (let i = 0; i < 5; i++) await ring("Swipe up");
  assert.match(await hud.getAttribute("aria-label"), /Send reviewed order \(1\)/i);
  await ring("Tap to select");
  assert.match(await hud.getAttribute("aria-label"), /S1 Salmon - firing/i);
  assert.doesNotMatch(await hud.getAttribute("aria-label"), /S1 Salmon - draft/i);
  assert.match(await page.locator("#teams").textContent(), /demo does not send to a point-of-sale system/i);
  assert.match(await page.locator("#ear").textContent(), /Nothing is sent to Telegram/i);
  await page.locator('[data-guide="dish"]').click();
  await lens.press("Escape");
  await page.getByRole("button", { name: "Swipe down" }).click();
  await page.getByRole("button", { name: "Swipe up" }).click();
  await page.getByRole("button", { name: "Tap to select" }).click();
  const status = page.locator("#ear");
  const pick = async (index) => page.locator("#example").selectOption({ index });
  await pick(1);
  assert.match(await status.textContent(), /preview/i);
  await page.locator("#cancel-message").click();
  assert.match(await status.textContent(), /cancelled/i);
  assert.equal(await page.evaluate(() => document.activeElement?.id), "say-input");
  await pick(1);
  await page.clock.runFor(3500);
  await page.locator('[data-guide="notes"]').click();
  assert.match(await hud.getAttribute("aria-label"), /dressing/i);
  await page.locator("#undo-message").click();
  assert.equal(await page.evaluate(() => document.activeElement?.id), "say-input");
  await pick(2);
  await page.clock.runFor(3500);
  await page.locator('[data-guide="messages"]').click();
  await page.clock.runFor(8500);
  await page.locator('[data-guide="messages"]').click();
  assert.match(await hud.getAttribute("aria-label"), /Checking ingredients/i);
  await page.locator("#mic").click();
  assert.match(await status.textContent(), /couldn’t use the mic/i);
  await page.locator("#restart").click();
  assert.match(await status.textContent(), /fictional/i);

  const social = await page.evaluate(async () => {
    const img = new Image();
    img.src = document.querySelector('meta[property="og:image"]').content.replace("https://omotenashi.qolso.com/", "./");
    await img.decode();
    return [img.naturalWidth, img.naturalHeight];
  });
  assert.deepEqual(social, [1200, 630]);
  const deviceApp = await page.request.get(`${url}app/`);
  assert.ok(deviceApp.ok(), "G2 app link");
  assert.match(await deviceApp.text(), /name="robots" content="noindex"/, "Real G2 app, not a homepage fallback");
  const video = page.locator("#demo video");
  if (await video.count()) {
    const source = await video.locator("source").getAttribute("src");
    const res = await page.request.get(new URL(source, url).href, { headers: { Range: "bytes=0-1" } });
    assert.equal(res.status(), 206, "Video supports seeking");
    assert.match(res.headers()["content-type"], /^video\/mp4/);
    await video.evaluate(async (element) => {
      element.muted = true;
      await element.play();
    });
    await page.waitForFunction(() => document.querySelector("#demo video").currentTime > 0);
    await video.evaluate((element) => element.pause());
    const track = video.locator("track");
    if (await track.count()) {
      const captions = await page.request.get(new URL(await track.getAttribute("src"), url).href);
      assert.match(await captions.text(), /^WEBVTT/);
      assert.ok(await page.getByText("Read the demo transcript", { exact: true }).count());
    }
    if (await video.getAttribute("poster")) {
      assert.ok((await page.request.get(new URL(await video.getAttribute("poster"), url).href)).ok(), "Video poster served");
    }
  } else {
    assert.equal(await page.getByRole("link", { name: "Watch the demo" }).count(), 0, "Absent video leaves no dead CTA");
  }
  const planLinks = await page.locator('#plans .button').evaluateAll(links => links.map(link => ({ text: link.textContent.trim(), href: link.getAttribute('href') })));
  assert.match(planLinks[0].text, /Start free/);
  assert.equal(planLinks[0].href, '/app/?account=1');
  assert.match(planLinks[1].text, /Test checkout/);
  assert.match(await page.locator('.venue-plan .price').textContent(), /\$2\.99.*planned/);
  assert.match(await page.locator('.venue-plan').textContent(), /30 voice minutes, pooled each month/);
  assert.equal(planLinks[1].href, '/app/?account=1&plan=venue');
  assert.match(await page.locator('.venue-plan .plan-note').textContent(), /no real payment or live team activation/i);
  // A pressed Coach toggle once drew dark text on its dark deck.
  await page.locator(".practice-drawer").evaluate((node) => { node.open = true; });
  const coachContrast = await page.locator("#coach").evaluate((node) => {
    const luminance = (colour) => {
      const [r, g, b] = colour.match(/[\d.]+/g).map((v) => v / 255).map((v) => v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
      return 0.2126 * r + 0.7152 * g + 0.0722 * b;
    };
    const [a, b] = [getComputedStyle(node).color, getComputedStyle(node.closest(".control-deck")).backgroundColor].map(luminance);
    return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
  });
  assert.equal(await page.locator("#coach").getAttribute("aria-pressed"), "true");
  assert.ok(coachContrast >= 4.5, `Coach label contrast ${coachContrast.toFixed(2)}`);

  // Reduced motion: nothing starts hidden, shifted or swaying.
  const quiet = await browser.newPage();
  await quiet.emulateMedia({ reducedMotion: "reduce" });
  await quiet.goto(url);
  assert.equal(await quiet.locator(".reveal, .is-waiting").count(), 0, "reduced motion hides nothing");
  assert.equal(await quiet.evaluate(() => document.getAnimations().length), 0, "reduced motion runs no animation");
  await quiet.close();
  // Full motion: the dressing moves aside once seen, and the noren comes to rest in under five seconds.
  const lively = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  await lively.emulateMedia({ reducedMotion: "no-preference" });
  await lively.goto(url);
  const swaying = () => lively.locator(".noren-panel").evaluateAll((cloths) => cloths.some((cloth) => Number.parseFloat(cloth.style.getPropertyValue("--sway")) !== 0));
  await lively.waitForFunction(() => [...document.querySelectorAll(".noren-panel")].some((cloth) => Math.abs(Number.parseFloat(cloth.style.getPropertyValue("--sway"))) > 0.1));
  await lively.waitForTimeout(4800);
  assert.equal(await swaying(), false, "noren rests within five seconds");
  assert.equal(await lively.locator(".table-art.is-waiting").count(), 1);
  await lively.locator(".table-art").evaluate((node) => node.scrollIntoView({ block: "center", behavior: "instant" }));
  await lively.waitForFunction(() => !document.querySelector(".table-art.is-waiting"));
  await lively.close();

  for (const [name, heading] of [["privacy", "Privacy"], ["terms", "Beta terms"]]) {
    assert.equal(await page.locator(`.foot a[href$="${name}.html"]`).count(), 1, `${name} footer link`);
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await page.goto(new URL(`${name}.html`, url).href);
      assert.equal(await page.locator("h1").textContent(), heading);
      assert.equal(await page.evaluate(() => [...document.querySelectorAll("h1, h2, p, li, a")].filter((node) => {
        const { left, right } = node.getBoundingClientRect();
        return node.getClientRects().length && !node.matches(".skip") && (left < 0 || right > document.documentElement.clientWidth + 1);
      }).length), 0, `${name} fits ${width}px`);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), `${name} does not scroll sideways at ${width}px`);
    }
    assert.match(await page.locator("main").textContent(), /real card/i);
    await page.setViewportSize({ width: 1280, height: 900 });
    await page.screenshot({ path: join(out, `${name}-1280.png`), fullPage: true });
    await page.goto(url);
  }
  assert.deepEqual(errors, [], "Browser or asset errors");
  console.log(`Passed 14 home layouts, 14 policy-page layouts, motion checks and the simulator smoke test. Screenshots: ${out}`);
} finally {
  await browser?.close();
  await server?.close();
}
