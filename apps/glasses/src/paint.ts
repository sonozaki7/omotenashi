// Draws HUD cells onto a canvas. DOM only, and only inside functions, so importing this module in Node
// (the unit tests) is harmless. Three callers: the glasses rasterizer (gray on black; the host turns the
// PNG into its 4-bit green), the phone mirror and the website simulator (the same shapes in G2 green).

import { ICON_SHAPES, type IconId } from "../../../shared/icons";
import { TONE_GRAY, W, H, type Cell, type Hud, type ImageBox, type TextBox, type Tone } from "./hud";
import { LINE_HEIGHT } from "./textfit";

const paths = new Map<string, Path2D>();

function pathFor(d: string): Path2D {
  let path = paths.get(d);
  if (!path) {
    path = new Path2D(d);
    paths.set(d, path);
  }
  return path;
}

export type Palette = (tone: Tone) => string;

/** Gray on black: what the glasses get. */
export const GRAY: Palette = (tone) => {
  const level = TONE_GRAY[tone];
  return `rgb(${level}, ${level}, ${level})`;
};

/** The G2's green, for mirrors and the website. */
export const GREEN: Palette = (tone) => {
  const alpha = { hot: 1, warm: 0.82, cool: 0.6, dim: 0.36 }[tone];
  return `rgba(94, 255, 140, ${alpha})`;
};

const BACKGROUND = "#000";

export function paintIcon(ctx: CanvasRenderingContext2D, id: IconId, x: number, y: number, size: number, color: string, weight = 2): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(size / 24, size / 24);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = weight;
  ctx.lineCap = "round";
  ctx.lineJoin = "round";
  for (const shape of ICON_SHAPES[id]) {
    if (shape.startsWith("*")) ctx.fill(pathFor(shape.slice(1)));
    else ctx.stroke(pathFor(shape));
  }
  ctx.restore();
}

function roundedRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  const radius = Math.max(0, Math.min(r, w / 2, h / 2));
  if (typeof ctx.roundRect === "function") {
    ctx.roundRect(x, y, w, h, radius);
    return;
  }
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

const SANS = 'Inter, ui-sans-serif, system-ui, -apple-system, "Segoe UI", Helvetica, Arial, sans-serif';

export function paintCell(ctx: CanvasRenderingContext2D, cell: Cell, palette: Palette = GRAY): void {
  const color = palette(cell.tone);
  switch (cell.kind) {
    case "icon": {
      if (cell.invert) {
        // A filled tile with the icon cut out in black: the strongest mark the display can make.
        const pad = Math.max(2, Math.round(cell.size * 0.12));
        ctx.save();
        ctx.fillStyle = color;
        roundedRect(ctx, cell.x - pad, cell.y - pad, cell.size + pad * 2, cell.size + pad * 2, cell.size * 0.22);
        ctx.fill();
        ctx.restore();
        paintIcon(ctx, cell.icon, cell.x, cell.y, cell.size, BACKGROUND, 2.4);
      } else {
        paintIcon(ctx, cell.icon, cell.x, cell.y, cell.size, color, 2.3);
      }
      return;
    }
    case "label": {
      ctx.save();
      ctx.fillStyle = cell.knock ? BACKGROUND : color;
      ctx.font = `${cell.bold ? 700 : 500} ${cell.size}px ${SANS}`;
      ctx.textAlign = cell.align ?? "left";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(cell.text, cell.x, cell.y);
      ctx.restore();
      return;
    }
    case "rect": {
      ctx.save();
      roundedRect(ctx, cell.x, cell.y, cell.w, cell.h, cell.r ?? 0);
      if (cell.fill) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = cell.line ?? 1.5;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case "circle": {
      ctx.save();
      ctx.beginPath();
      ctx.arc(cell.x, cell.y, cell.r, 0, Math.PI * 2);
      if (cell.fill) {
        ctx.fillStyle = color;
        ctx.fill();
      } else {
        ctx.strokeStyle = color;
        ctx.lineWidth = cell.line ?? 1.5;
        ctx.stroke();
      }
      ctx.restore();
      return;
    }
    case "bar": {
      ctx.save();
      ctx.fillStyle = palette("dim");
      ctx.fillRect(cell.x, cell.y, cell.w, cell.h);
      ctx.fillStyle = color;
      ctx.fillRect(cell.x, cell.y, Math.round(cell.w * Math.max(0, Math.min(1, cell.value))), cell.h);
      ctx.restore();
    }
  }
}

/** One image container's pixels: gray icons on black. Black is unlit on the glasses, so it reads as clear. */
export function paintImageBox(ctx: CanvasRenderingContext2D, box: ImageBox, palette: Palette = GRAY): void {
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, box.width, box.height);
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, box.width, box.height);
  ctx.clip();
  for (const cell of box.cells) paintCell(ctx, cell, palette);
  ctx.restore();
}

/** PNG bytes of one image box, as base64. */
export async function rasterizeImage(box: ImageBox): Promise<string> {
  const canvas = document.createElement("canvas");
  canvas.width = box.width;
  canvas.height = box.height;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Canvas 2D is unavailable");
  paintImageBox(ctx, box);
  const url = canvas.toDataURL("image/png");
  return url.slice(url.indexOf(",") + 1);
}

const BRIGHT: Record<number, Tone> = { 4: "hot", 3: "warm", 2: "cool", 1: "dim" };

function paintText(ctx: CanvasRenderingContext2D, box: TextBox, palette: Palette): void {
  if (box.capture) return;
  const color = palette(BRIGHT[Math.max(1, Math.min(4, box.brightness))] ?? "warm");
  ctx.save();
  if (box.border) {
    ctx.strokeStyle = palette("dim");
    ctx.lineWidth = 1;
    roundedRect(ctx, box.x + 0.5, box.y + 0.5, box.width - 1, box.height - 1, 4);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.rect(box.x, box.y, box.width, box.height);
  ctx.clip();
  ctx.fillStyle = color;
  ctx.font = `500 19px ${SANS}`;
  ctx.textBaseline = "alphabetic";
  const pad = box.padding ?? (box.border ? 6 : 0);
  const lines = box.content.split("\n");
  lines.forEach((line, index) => {
    // The browser font is not the glass firmware font. Fit the fallback metrics to the
    // checked container instead of clipping a word whose browser glyphs are wider.
    ctx.fillText(line, box.x + pad + 2, box.y + pad + 20 + index * LINE_HEIGHT, box.width - 2 * pad - 4);
  });
  ctx.restore();
}

/**
 * The whole screen, as the glasses would show it, on a 576 x 288 canvas (scaled by the caller's CSS).
 * Images are painted onto offscreen canvases first so a cell never draws outside its container.
 */
export function paintHud(ctx: CanvasRenderingContext2D, hud: Hud, palette: Palette = GREEN): void {
  ctx.save();
  ctx.fillStyle = BACKGROUND;
  ctx.fillRect(0, 0, W, H);
  // Paint images at the target's pixel density so a 2x canvas stays sharp.
  const scale = Math.max(1, ctx.getTransform().a);
  for (const box of hud.images) {
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(box.width * scale);
    canvas.height = Math.round(box.height * scale);
    const inner = canvas.getContext("2d");
    if (!inner) continue;
    inner.scale(scale, scale);
    paintImageBox(inner, box, palette);
    ctx.drawImage(canvas, box.x, box.y, box.width, box.height);
  }
  for (const box of hud.text) paintText(ctx, box, palette);
  ctx.restore();
}
