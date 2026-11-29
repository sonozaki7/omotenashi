import type { Hud } from "./hud";

/** The gestures the phone reader and the glasses reader share. */
export type ReaderGesture = "up" | "down" | "tap" | "double";

export interface ReaderControls {
  next(): void;
  previous(): void;
  close(): void;
}

export interface ReaderAdapter {
  setPage?(index: number): void;
  open(pages: string[], title: string, controls: ReaderControls): void;
}

export interface ReaderSession {
  title: string;
  pages: string[];
  index: number;
  controls: ReaderControls;
}

/**
 * Keep the original characters and line breaks while making pages small enough for the G2.
 * Array.from is intentional: it does not split a Unicode code point in the middle.
 */
export function paginateText(text: string, maxChars = 360): string[] {
  const clean = text.trim();
  if (!clean) return [];
  const characters = Array.from(clean);
  const pages: string[] = [];
  let offset = 0;
  while (offset < characters.length) {
    const end = Math.min(characters.length, offset + maxChars);
    if (end === characters.length) {
      pages.push(characters.slice(offset).join("").trim());
      break;
    }
    let split = end;
    for (let i = end; i > offset; i -= 1) {
      if (/\s/u.test(characters[i - 1] ?? "")) {
        split = i;
        break;
      }
    }
    const page = characters.slice(offset, split).join("").trim();
    if (page) pages.push(page);
    offset = split;
    while (offset < characters.length && /\s/u.test(characters[offset] ?? "")) offset += 1;
  }
  return pages;
}

/**
 * A small stateful bridge shared by the phone reader and the real Even Hub display.
 * It does not emulate a G2 in the browser: the caller supplies the existing SDK-backed
 * renderer and can leave it undefined when the app is running as a phone preview.
 */
export function createPersonalReader(render: (hud: Hud) => void): ReaderAdapter & {
  readonly active: boolean;
  readonly session: ReaderSession | undefined;
  handle(gesture: ReaderGesture): boolean;
  close(): void;
} {
  let current: ReaderSession | undefined;

  const draw = () => {
    if (!current) return;
    render(readerHud(current));
  };

  const adapter: ReaderAdapter & {
    readonly active: boolean;
    readonly session: ReaderSession | undefined;
    handle(gesture: ReaderGesture): boolean;
    close(): void;
  } = {
    get active() { return Boolean(current); },
    get session() { return current; },
    open(pages, title, controls) {
      if (!pages.length) return;
      current = { pages: [...pages], title, index: 0, controls };
      draw();
    },
    setPage(index) {
      if (!current || !Number.isInteger(index)) return;
      const next = Math.max(0, Math.min(current.pages.length - 1, index));
      if (current.index === next) return;
      current.index = next;
      draw();
    },
    handle(gesture) {
      if (!current) return false;
      if (gesture === "up") current.controls.previous();
      else if (gesture === "down" || gesture === "tap") current.controls.next();
      else current.controls.close();
      return true;
    },
    close() {
      if (!current) return;
      current = undefined;
    },
  };

  // The phone controls call the same control object as the glasses gestures. The adapter
  // therefore remains the single source of truth for the page index.
  const originalOpen = adapter.open.bind(adapter);
  adapter.open = (pages, title, controls) => {
    const wrapped: ReaderControls = {
      next: () => {
        if (!current) return;
        current.index = Math.min(current.pages.length - 1, current.index + 1);
        controls.next();
        draw();
      },
      previous: () => {
        if (!current) return;
        current.index = Math.max(0, current.index - 1);
        controls.previous();
        draw();
      },
      close: () => {
        controls.close();
        current = undefined;
      },
    };
    originalOpen(pages, title, wrapped);
  };
  return adapter;
}

/** Render a words-only page for the actual Even G2 display. */
export function readerHud(session: Pick<ReaderSession, "title" | "pages" | "index">): Hud {
  const page = session.pages[session.index] ?? "";
  return {
    text: [
      { name: "capture", id: 1, content: " ", brightness: 1, x: 0, y: 0, width: 576, height: 288, capture: true },
      { name: "reader-title", id: 2, content: session.title, brightness: 4, x: 16, y: 4, width: 544, height: 28 },
      { name: "reader-page", id: 3, content: page, brightness: 3, x: 16, y: 42, width: 544, height: 185 },
      { name: "reader-controls", id: 4, content: `${session.index + 1}/${session.pages.length} · Swipe: page · Tap: next · Double-tap: back`, brightness: 2, x: 16, y: 252, width: 544, height: 30 },
    ],
    images: [],
  };
}
