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
    // Keep the copy-button check away from the real clipboard.
    Object.defineProperty(navigator, "clipboard", { value: { writeText: async (text) => { window.copiedText = text; } } });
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
        const [free, venue] = [...document.querySelectorAll(".plan")].map((plan) => ({ top: plan.getBoundingClientRect().top, button: plan.querySelector(".button").getBoundingClientRect().top }));
        if (free.top === venue.top && Math.abs(free.button - venue.button) > 1) failures.push(`Plan buttons are not level: ${free.button} and ${venue.button}`);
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
    assert.match(await page.locator("#demo").textContent(), /Judge demo[\s\S]*2:54[\s\S]*official G2 simulator[\s\S]*Fictional venues[\s\S]*not filmed through glasses/, "The film says what it is");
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
  // Installing, trying in a browser, saving content and testing payment are separate. Each has one name and one
  // destination: no link can promise one and open another.
  const links = await page.locator("a[href]").evaluateAll((nodes) => nodes.map((node) => ({
    text: node.textContent.replace("↗", "").trim(), href: node.getAttribute("href"), button: node.matches(".button"),
  })));
  for (const [text, href, count] of [["Install on G2", "/install.html", 4], ["Try in browser", "/app/", 3], ["Save your own content", "/app/?account=1", 2], ["Test Stripe checkout", "/checkout.html", 1]]) {
    const matches = links.filter((link) => link.text === text || link.href === href).map((link) => `${link.text} -> ${link.href}`);
    assert.deepEqual(matches, Array(count).fill(`${text} -> ${href}`));
  }
  assert.deepEqual(links.filter((link) => /^\/app\/./.test(link.href) && link.href !== "/app/?account=1"), [], "No other way into the app");
  assert.ok(links.every((link) => link.href !== "/app/?account=1" || !link.button), "The account link stays secondary");
  assert.ok(links.every((link) => !link.href.includes("stripe.com")), "Payment tests start on the test-only page");
  assert.deepEqual(await page.locator("#plans .button").evaluateAll((nodes) => nodes.map((node) => node.getAttribute("href"))), ["/app/", "/checkout.html"]);
  assert.match(await page.locator(".plan:not(.venue-plan) .plan-note").textContent(), /Practice needs no account or card/);
  assert.match(await page.locator(".venue-plan .price").textContent(), /\$2\.99.*planned/);
  assert.match(await page.locator(".venue-plan").textContent(), /Test only[\s\S]*30 voice minutes, pooled each month/);
  assert.match(await page.locator(".venue-plan .plan-note").textContent(), /sandbox: no real charge and no live venue activation\. No account needed\. Never enter a real card/);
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

  // Static pages. vite preview answers a missing page with the homepage, so check each page's own heading.
  for (const name of ["privacy", "terms", "install"]) assert.equal(await page.locator(`.foot a[href$="${name}.html"]`).count(), 1, `${name} footer link`);
  const returned = "checkout.html?result=test-complete";
  const staticPages = [
    ["privacy", "privacy.html", "Privacy", /real card/i],
    ["terms", "terms.html", "Beta terms", /real card/i],
    ["install", "install.html", "Install on your G2.", /not on a physical G2 or R1 ring/],
    ["checkout", "checkout.html", "Test checkout. No real charge.", /TEST ONLY[\s\S]*Never enter a real card/],
    ["checkout-returned", returned, "Test over. No real charge.", /TEST ONLY[\s\S]*Nothing was turned on in Omotenashi: no plan, venue or account/],
  ];
  const visit = async (path) => {
    await page.goto(new URL(path, url).href);
    await page.evaluate(() => document.fonts.ready);
  };
  for (const [name, path, heading, text] of staticPages) {
    for (const width of widths) {
      await page.setViewportSize({ width, height: 844 });
      await visit(path);
      assert.equal(await page.locator("h1:visible").textContent(), heading);
      const failures = await page.evaluate(async () => {
        const failures = [];
        await Promise.all([...document.images].map((img) => img.decode().catch(() => failures.push(`Image failed: ${img.src}`))));
        const { clientWidth, scrollWidth } = document.documentElement;
        if (scrollWidth > clientWidth) failures.push(`Page overflows: ${scrollWidth} > ${clientWidth}`);
        // The noren may run off a phone's screen. The text, and the white slip with the code or card, may not.
        for (const node of document.querySelectorAll("h1, h2, p, li, a, button, dt, dd, figcaption, .slip, .slip img")) {
          if (!node.getClientRects().length || node.matches(".skip")) continue;
          const slip = node.parentElement.closest(".slip")?.getBoundingClientRect();
          const { left, right } = slip ?? { left: 0, right: clientWidth };
          const range = document.createRange();
          range.selectNodeContents(node);
          if ([node.getBoundingClientRect(), ...range.getClientRects()].some((rect) => rect.width && (rect.left < left - 1 || rect.right > right + 1)) && !node.matches(".slip")) failures.push(`Outside its space: ${node.textContent.trim().slice(0, 48) || node.nodeName}`);
        }
        const slip = document.querySelector(".slip")?.getBoundingClientRect();
        if (slip && (slip.left < 0 || slip.right > clientWidth)) failures.push("The slip is cut off");
        const code = document.querySelector(".slip > img");
        if (code && code.getBoundingClientRect().width < 190) failures.push(`The code is too small to scan easily: ${code.getBoundingClientRect().width}px`);
        if (document.getAnimations().length) failures.push("Reduced motion still animates");
        return failures;
      });
      assert.deepEqual(failures, [], `${name} at ${width}px`);
      if (shots.has(width)) await page.screenshot({ path: join(out, `${name}-${width}.png`), fullPage: true });
    }
    assert.match(await page.locator("main").innerText(), text);
  }

  await visit("install.html");
  assert.equal(await page.locator(".steps li").count(), 4);
  assert.match(await page.locator(".steps").textContent(), /Even Hub tab[\s\S]*developer section[\s\S]*Scan QR/);
  assert.equal(await page.locator(".steps a").getAttribute("href"), "https://hub.evenrealities.com/login");
  assert.equal(await page.locator('.slip img[src="/media/g2-qr.svg"]').count(), 1);
  assert.match(await page.locator("main").textContent(), /not a permanent install[\s\S]*isn’t listed in the Even Hub store yet/);
  assert.deepEqual([...new Set(await page.locator('a[href^="/app/"]').evaluateAll((nodes) => nodes.map((node) => `${node.textContent} -> ${node.getAttribute("href")}`)))], ["Try in browser -> /app/"]);
  const download = await page.getByRole("link", { name: "Download omotenashi.ehpk" }).getAttribute("href");
  const version = download.match(/^https:\/\/github\.com\/sonozaki7\/omotenashi\/releases\/download\/v(\d+\.\d+\.\d+)\/omotenashi\.ehpk$/)?.[1];
  assert.ok(version, "The package is a direct download");
  assert.ok((await page.locator("#package").textContent()).includes(`Version ${version}`), "The package label matches its link");

  // The only way to Stripe is its test link. A live payment link has no test_ prefix.
  await visit("checkout.html");
  assert.deepEqual(await page.locator('a[href*="stripe.com"]').evaluateAll((nodes) => nodes.map((node) => [node.textContent, node.getAttribute("href")])),
    [["Open Stripe test checkout ↗", "https://buy.stripe.com/test_6oU9AVb2idnn90m3aw6Ri03"]]);
  assert.equal(await page.locator('form, input, a[href*="account"]').count(), 0, "No account, and no card details are collected here");
  const checkoutText = await page.locator("main").innerText();
  for (const phrase of ["4242 4242 4242 4242", "Any future date", "Any 3 digits", "It won’t activate a venue", "you don’t need an Omotenashi account", "Sandbox", "getnightforge.com sandbox", "It isn’t a live Qolso merchant account", "Choose USD to test the listed $2.99 price"]) {
    assert.ok(checkoutText.includes(phrase), `Checkout says: ${phrase}`);
  }
  await page.locator("#copy").click();
  assert.equal(await page.evaluate(() => window.copiedText), "4242424242424242");
  assert.equal(await page.locator("#copy").textContent(), "Copied");
  // Anyone can open the return address, so it never says a payment worked or that anything is on.
  await visit(returned);
  assert.doesNotMatch(await page.locator("main").innerText(), /success|thank you|welcome|payment (complete|received)|subscribed|activated|now active/i);
  assert.equal(await page.locator('a[href*="stripe.com"]:visible').count(), 0);
  for (const query of ["?result=success", "?result=", "?session_id=example"]) {
    await visit(`checkout.html${query}`);
    assert.equal(await page.locator("h1:visible").textContent(), "Test checkout. No real charge.", `${query} is ignored`);
  }
  assert.deepEqual(errors, [], "Browser or asset errors");
  console.log(`Passed ${2 * widths.length} home layouts, ${staticPages.length * widths.length} static-page layouts, link, install, test-checkout and motion checks, and the simulator smoke test. Screenshots: ${out}`);
} finally {
  await browser?.close();
  await server?.close();
}
