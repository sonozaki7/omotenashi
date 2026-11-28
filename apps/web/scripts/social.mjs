#!/usr/bin/env node
// Regenerate the checked-in social card after updating the HUD renders:
//   node apps/web/scripts/social.mjs
// Uses Playwright from apps/glasses and a local Chrome or Playwright Chromium.
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { chromium } from "../../glasses/node_modules/playwright/index.mjs";

const url = (name) => new URL(name, import.meta.url);
const data = (path, type) => `data:${type};base64,${readFileSync(url(path)).toString("base64")}`;
const hud = (...names) => data(
  names.map((name) => `../../../docs/media/hud-${name}.png`).find((name) => existsSync(url(name))) ?? "",
  "image/png",
);
const media = "../../../apps/site/media";
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const executablePath = process.env.CHROME_PATH || (existsSync(chrome) ? chrome : undefined);
const browser = await chromium.launch({ executablePath });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.setContent(`<!doctype html><html lang="en"><meta charset="utf-8">
    <style>
      @font-face {font-family: Instrument;src: url("${data(`${media}/instrument-serif-regular.woff2`, "font/woff2")}") format("woff2");}
      @font-face {font-family: Instrument;src: url("${data(`${media}/instrument-serif-italic.woff2`, "font/woff2")}") format("woff2");font-style:italic;}
      @font-face {font-family: Inter;src: url("${data(`${media}/inter-var-latin.woff2`, "font/woff2")}") format("woff2");font-weight:100 900;}
      * {box-sizing:border-box}
      body {margin:0;background:#f5efe4;color:#24345c;font:500 22px/1.36 Inter,sans-serif;}
      main {display:grid; grid-template-columns:1fr 520px;align-items:center;gap:28px;padding:20px 56px;height:630px;}
      header {display:flex;align-items:center;gap:12px;font-weight:750;font-size:23px}
      header img {width:34px}
      h1 {font:400 82px/.93 Instrument,serif;letter-spacing:-.02em;margin:44px 0 24px}
      em {color:#a63420}
      p {margin:0;max-width:32ch}
      small {display:block;margin-top:42px;font-size:14px;text-transform:uppercase;letter-spacing:.14em;color:#a63420;}
      .screens {margin:0;border-radius:18px;background:#171f31;padding:19px 20px;color:#e4ebff;display:grid;gap:9px;}
      .screens p {display:flex;justify-content:space-between;max-width:none;font-size:13px;letter-spacing:.15em;text-transform:uppercase}
      .screens p:nth-of-type(2) {margin-top:7px;}
      .screens img {width:100%;aspect-ratio:2/1;object-fit:contain;border-radius:7px;border:1px solid #525e55;background:#000;}
    </style>
    <main>
      <div>
        <header><img src="${data("../../../apps/site/favicon.svg", "image/svg+xml")}" alt="">Omotenashi</header>
        <h1>Eyes on your guests.<br><em>Details in view.</em></h1>
        <p>See the next course, guest preferences and service cues on Even G2.</p>
        <small>omotenashi.qolso.com</small>
      </div>
      <div class="screens">
        <p><span>Omakase</span><span>01</span></p>
        <img alt="Omakase display" src="${hud("counter-course", "counter-now")}">
        <p><span>Diner</span><span>02</span></p>
        <img alt="Diner display" src="${hud("floor-now", "floor-table")}">
      </div>
    </main>`);
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: fileURLToPath(url(`${media}/social.jpg`)), type: "jpeg", quality: 88 });
  console.log("Generated apps/site/media/social.jpg (1200 × 630).");
} finally {
  await browser.close();
}
