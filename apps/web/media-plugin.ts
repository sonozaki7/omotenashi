import { readFileSync, readdirSync } from "node:fs";
import type { Plugin } from "vite";

const originalMedia = new URL("../../docs/media/", import.meta.url);
const demo = "omotenashi-demo.mp4";
const filmVersion = "0.4.1"; // Fixed-name public film URL; bust prior green-film caches.
const poster = "omotenashi-demo-poster.jpg";
const captions = "media/omotenashi-demo.vtt";
const srt = "omotenashi-demo.srt";
const videoFiles = new Set([demo, poster, "omotenashi-teaser.mp4", "omotenashi-demo.vtt", "omotenashi-live-telegram.mp4", "omotenashi-live-telegram-poster.jpg", "omotenashi-live-telegram.vtt"]);

const escapeHtml = (value: string) => value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Resolve media at build time. An absent render should not create a broken
// image (or be replaced by a different screen with misleading alt text).
export function mediaPlugin(): Plugin {
  function assets(): Map<string, Buffer> {
    const files = new Map<string, Buffer>();
    try {
      for (const name of readdirSync(originalMedia)) {
        const dir = /^hud-[a-z0-9-]+\.png$/.test(name) ? "media/hud" : videoFiles.has(name) ? "media" : undefined;
        if (dir) files.set(`${dir}/${name}`, readFileSync(new URL(name, originalMedia)));
      }
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    }
    return files;
  }

  const media = assets();
  try {
    const text = readFileSync(new URL(srt, originalMedia), "utf8").trim();
    if (text && !media.has(captions)) {
      // The video renderer exports SRT. Web video uses WebVTT for subtitles.
      media.set(captions, Buffer.from(`WEBVTT\n\n${text.replace(/(\d{2}:\d{2}:\d{2}),(\d{3})/g, "$1.$2")}\n`));
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
  const transcript = media.get(captions)?.toString().trim().split(/\r?\n\s*\r?\n/)
    .flatMap((cue) => {
      const lines = cue.split(/\r?\n/);
      const timing = lines.findIndex((line) => line.includes("-->"));
      return timing < 0 ? [] : [`<p>${escapeHtml(lines.slice(timing + 1).join(" "))}</p>`];
    }).join("");

  return {
    name: "omotenashi-media",
    configureServer(server) {
      server.middlewares.use((request, response, next) => {
        const path = request.url?.split("?")[0]?.slice(1);
        const data = path && media.get(path);
        if (!data) return next();
        const type = path.endsWith(".png") ? "image/png" : path.endsWith(".jpg") ? "image/jpeg" :
          path.endsWith(".vtt") ? "text/vtt; charset=utf-8" : "video/mp4";
        response.setHeader("Content-Type", type);
        response.end(data);
      });
    },
    generateBundle() {
      for (const [fileName, source] of media) this.emitFile({ type: "asset", fileName, source });
    },
    transformIndexHtml: {
      order: "post",
      handler(html) {
        const hasDemo = media.has(`media/${demo}`);
        return html.replace(/<!-- demo:only -->([\s\S]*?)<!-- \/demo:only -->/g, (_, content: string) => hasDemo ? content : "")
          .replace(/<figure data-hud="(hud-[a-z0-9-]+)"><img ([^>]+)\/><figcaption>([^<]+)<\/figcaption><\/figure>/g,
            (_, name: string, attr: string, caption: string) => {
              const path = `media/hud/${name}.png`;
              const data = media.get(path);
              if (!data) return "";
              // PNG IHDR stores the original dimensions. Reserve space even before lazy loading.
              const width = data.readUInt32BE(16);
              const height = data.readUInt32BE(20);
              return `<figure><img src="${path}" ${attr}width="${width}" height="${height}" loading="lazy" decoding="async" /><figcaption>${caption}</figcaption></figure>`;
            })
          .replace(" data-demo></video>", () => {
            const posterAttr = media.has(`media/${poster}`) ? ` poster="media/${poster}?v=${filmVersion}"` : "";
            const track = media.has(captions) ?
              `<track kind="captions" src="${captions}?v=${filmVersion}" srclang="en" label="Scene descriptions" />` : "";
            return `${posterAttr}><source src="media/${demo}?v=${filmVersion}" type="video/mp4" />${track}<a href="media/${demo}?v=${filmVersion}">Download the demo video</a></video>`;
          })
          .replace("<!-- demo:transcript -->", transcript ?
            `<details class="disclosure transcript"><summary>Read the demo transcript</summary>${transcript}</details>` : "");
      },
    },
  };
}
