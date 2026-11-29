// Geometry of every glasses screen on the 576 x 288 canvas. Pure: it returns text boxes (the words) and
// image boxes (declarative icon cells), and the tests check them against the Even Hub limits without a
// DOM. `paint.ts` turns an image box into pixels.
//
// Even Hub allows 8 text containers and 4 image containers per page; each image is 20-288 x 20-144 px.
// The micro-LED shows brightness, not colour, so meaning is carried by shape (icons), weight (a severe
// allergen is a filled tile with a black icon) and brightness (what needs you is brightest).
// Icons never carry the only copy of something that matters: with icons off ("Words only", or a host
// that refuses images) the words still say everything.

import {
  ALLERGEN_NAME,
  ALLERGEN_SHORT,
  ALLERGENS,
  TAG_NAME,
  type Alert,
  type AllergenId,
  type Floor,
  type Seat,
  type Table,
} from "../../../shared/contract";
import {
  channelById,
  dishById,
  dishName,
  minutesSince,
  primaryVerb,
  tableAllergens,
  tableById,
  unreadCount,
} from "../../../shared/engine";
import {
  ALERT_ICON,
  ALLERGEN_ICON,
  REQUEST_ICON,
  STATE_ICON,
  STATE_NAME,
  TAG_ICON,
  type IconId,
} from "../../../shared/icons";
import { coachSections, DINER_STEPS, dinerStep } from "../../../shared/coach";
import {
  ROWS_VISIBLE, channelIcon, counterRows, courseSeats, currentAlert, entries, homeRows,
  messageStatus, noteWhere, orderedMessages, statusIcon, windowStart, guestRecordText,
  type Entry, type Row, type Screen, type State,
} from "./model";
import { displayText, messagePages, pxTruncate, wrapText } from "./textfit";

export const W = 576;
export const H = 288;
export const MAX_TEXT = 8;
export const MAX_IMAGES = 4;
export const IMAGE_MIN = 20;
export const IMAGE_MAX_W = 288;
export const IMAGE_MAX_H = 144;
/** Text containers take ids 1..8; image containers follow, so ids never collide on one page. */
export const IMAGE_ID_BASE = 9;

export type Tone = "hot" | "warm" | "cool" | "dim";
export const TONE_LEVEL: Record<Tone, number> = { hot: 4, warm: 3, cool: 2, dim: 1 };
/** Gray value (0-255) each tone gets in an image. */
export const TONE_GRAY: Record<Tone, number> = { hot: 255, warm: 205, cool: 150, dim: 92 };

export type Cell =
  | { kind: "icon"; icon: IconId; x: number; y: number; size: number; tone: Tone; invert?: boolean }
  | { kind: "label"; text: string; x: number; y: number; size: number; tone: Tone; align?: "left" | "center" | "right"; bold?: boolean; knock?: boolean }
  | { kind: "rect"; x: number; y: number; w: number; h: number; tone: Tone; fill?: boolean; line?: number; r?: number }
  | { kind: "circle"; x: number; y: number; r: number; tone: Tone; fill?: boolean; line?: number }
  | { kind: "bar"; x: number; y: number; w: number; h: number; value: number; tone: Tone };

export interface TextBox {
  name: string;
  id: number;
  content: string;
  brightness: number;
  x: number;
  y: number;
  width: number;
  height: number;
  capture?: boolean;
  border?: boolean;
  padding?: number;
}

export interface ImageBox {
  name: string;
  id: number;
  x: number;
  y: number;
  width: number;
  height: number;
  cells: Cell[];
}

export interface Hud {
  text: TextBox[];
  images: ImageBox[];
}

/** A gesture and what it does, drawn as two icons side by side. */
export interface Cue {
  gesture: "tap" | "double" | "hold" | "swipe";
  does: IconId;
}

// ---------------------------------------------------------------------------------------------------
// Builders

class Page {
  readonly text: TextBox[] = [];
  readonly images: ImageBox[] = [];
  constructor(private readonly icons: boolean) {
    this.text.push({ name: "capture", id: 1, content: " ", brightness: 1, x: 0, y: 0, width: W, height: H, capture: true });
  }
  add(box: Omit<TextBox, "id">): this {
    const content = box.content.split("\n").map((line) => one(line, box.width - 8 - 2 * (box.padding ?? 0))).join("\n");
    this.text.push({ ...box, content, id: this.text.length + 1 });
    return this;
  }
  image(name: string, x: number, y: number, width: number, height: number, cells: Cell[]): this {
    if (!this.icons || cells.length === 0) return this;
    this.images.push({
      name,
      id: IMAGE_ID_BASE + this.images.length,
      x,
      y,
      width: Math.min(IMAGE_MAX_W, Math.max(IMAGE_MIN, width)),
      height: Math.min(IMAGE_MAX_H, Math.max(IMAGE_MIN, height)),
      cells,
    });
    return this;
  }
  done(): Hud {
    return { text: this.text, images: this.images };
  }
}

const one = (text: string, maxPx: number) => pxTruncate(displayText(text.replace(/\s+/g, " ").trim()), maxPx);
const paragraph = (text: string, width: number, lines: number) => wrapText(displayText(text), width - 10, lines, 160);

function chipCells(chips: { icon: IconId; label?: string; tone: Tone; invert?: boolean }[], width: number, height: number): Cell[] {
  // Right-aligned: measure first, then lay out from the right edge.
  const size = 20;
  const digit = 10;
  const gap = 12;
  const widths = chips.map((chip) => size + (chip.label ? 3 + chip.label.length * digit : 0));
  let x = width - widths.reduce((sum, value) => sum + value + gap, -gap) - 2;
  const cells: Cell[] = [];
  chips.forEach((chip, index) => {
    const top = Math.round((height - size) / 2);
    cells.push({ kind: "icon", icon: chip.icon, x, y: top, size, tone: chip.tone, ...(chip.invert ? { invert: true } : {}) });
    if (chip.label) cells.push({ kind: "label", text: chip.label, x: x + size + 3, y: top + 16, size: 17, tone: chip.tone, bold: true });
    x += widths[index]! + gap;
  });
  return cells;
}

function cueCells(cues: Cue[], listening = false): Cell[] {
  const cells: Cell[] = [];
  let x = 2;
  if (listening) {
    // The mic is open: a filled mic tile, so everyone wearing it knows the room is being listened to.
    cells.push({ kind: "icon", icon: "mic", x: x + 3, y: 6, size: 20, tone: "hot", invert: true });
    x += 36;
    cues = cues.filter((cue) => cue.gesture !== "hold");
  }
  for (const cue of cues) {
    cells.push({ kind: "icon", icon: cue.gesture, x, y: 5, size: 22, tone: "cool" });
    cells.push({ kind: "icon", icon: cue.does, x: x + 25, y: 5, size: 22, tone: "hot" });
    x += 47 + 13;
  }
  return cells;
}

function linkChip(state: State): { icon: IconId; tone: Tone } {
  return state.ui.link === "live" ? { icon: "live", tone: "cool" } : state.ui.link === "offline" ? { icon: "offline", tone: "hot" } : { icon: "sample", tone: "dim" };
}

/** The gesture strip: bottom-left, with the live-mic tile first when hands-free. */
function strip(page: Page, state: State, cues: Cue[]): void {
  page.image("ico-strip", 6, 254, 208, 34, cueCells(cues, state.ui.handsFree));
}

/** A recent result wins over the gesture hint. */
function footer(page: Page, state: State, hint: string, x = state.ui.icons ? 218 : 16, width = W - x - 8): void {
  const { flash, undo } = state.ui;
  const text = flash ? `${flash.text}${undo ? ' · Say "undo"' : ""}` : undo ? 'Say "undo" to take back' : hint;
  page.add({ name: "footer", content: text, brightness: flash || undo ? 4 : 2, x, y: 254, width, height: 30 });
}

function heading(page: Page, content: string, width = 552): void {
  page.add({ name: "header", content, brightness: 4, x: 16, y: 4, width, height: 29 });
}

function practice(state: State): string {
  return state.ui.link === "sample" ? " · Practice" : state.ui.link === "offline" ? " · Offline Practice" : state.ui.link === "cloud" ? " · No Telegram" : "";
}

function put(page: Page, name: string, content: string, y: number, brightness = 3, lines = 1, x = 16, width = W - x - 8): void {
  page.add({ name, content: lines > 1 ? paragraph(content, width, lines) : content, brightness, x, y, width, height: 27 * lines });
}

function wordBlock(page: Page, name: string, lines: string[], y: number, brightness = 3, x = 16, width = W - x - 8): void {
  page.add({ name, content: lines.join("\n"), brightness, x, y, width, height: 27 * lines.length });
}

function iconsForLines(page: Page, y: number, icons: IconId[]): void {
  page.image("ico-lines", 12, y, 30, icons.length * 29, icons.map((icon, i) =>
    ({ kind: "icon", icon, x: 4, y: i * 29 + 3, size: 20, tone: i === 0 ? "warm" : "cool" })));
}

function list(
  page: Page, state: State, rows: Entry[], y: number, height: number,
  options: { x?: number; width?: number; dual?: boolean; visible?: number } = {},
): Entry | undefined {
  const { ui } = state;
  const visible = options.visible ?? ROWS_VISIBLE;
  const start = windowStart(ui.cursor, rows.length, visible);
  const x = options.x ?? 12;
  const width = options.width ?? W - x - 10;
  const gutterWidth = options.dual ? 62 : 34;
  const cells: Cell[] = [];
  rows.slice(start, start + visible).forEach((entry, i) => {
    const selected = start + i === ui.cursor;
    const tone: Tone = selected || entry.alert?.priority === 4 || entry.unread ? "hot" : "cool";
    const localY = i * height;
    if (selected) cells.push({ kind: "rect", x: 0, y: localY + 3, w: 3, h: height - 7, tone: "hot", fill: true });
    cells.push({ kind: "icon", icon: entry.icon, x: 8, y: localY + 5, size: 21, tone });
    if (options.dual && entry.key && entry.key !== "new") {
      const message = state.floor.messages.find((item) => item.id === entry.key);
      if (message) cells.push({ kind: "icon", icon: statusIcon(message), x: 36, y: localY + 7, size: 18, tone });
    }
    put(page, `row${i + 1}`, `${!ui.icons && selected ? "> " : ""}${entry.label}`, y + localY + 1,
      tone === "hot" ? 4 : 2, 1, ui.icons ? x + gutterWidth : x, ui.icons ? width - gutterWidth : width);
  });
  page.image("ico-rows", x, y, gutterWidth, height * Math.min(visible, rows.length), cells);
  return rows[ui.cursor];
}

function nav(page: Page, state: State, text: string, action: IconId = "open", swipe = false): void {
  strip(page, state, [
    ...(swipe ? [{ gesture: "swipe", does: "menu" } as const] : []),
    { gesture: "tap", does: action },
    { gesture: "double", does: "back" },
  ]);
  footer(page, state, text);
}

function allergenIcon(allergen: AllergenId, x: number, y: number, size: number, severe: boolean): Cell {
  return { kind: "icon", icon: ALLERGEN_ICON[allergen], x, y, size, tone: severe ? "hot" : "warm", ...(severe ? { invert: true } : {}) };
}

function minutes(value: number): string {
  return value >= 60 ? `${Math.floor(value / 60)}h${String(value % 60).padStart(2, "0")}` : `${value}m`;
}

// ---------------------------------------------------------------------------------------------------
// Home (diner floor): status chips, floor map, the "needs you" list, detail pane.

function alertIcon(alert: Alert, floor: Floor): { icon: IconId; invert?: boolean } {
  if (alert.kind === "allergy" && alert.dish && alert.table) {
    const table = tableById(floor, alert.table);
    const seat = table?.seats.find((item) => item.n === alert.seat);
    const dish = dishById(floor, alert.dish);
    const hit = seat?.restrictions.find((item) => dish?.allergens.includes(item.allergen));
    if (hit) return { icon: ALLERGEN_ICON[hit.allergen], invert: hit.severity === "severe" };
  }
  if (alert.kind === "request" && alert.table) {
    const table = tableById(floor, alert.table);
    const request = table?.requests.find((item) => alert.id.endsWith(`:${item.id}`));
    if (request) return { icon: REQUEST_ICON[request.kind] };
  }
  return { icon: ALERT_ICON[alert.kind] };
}

function rowLabel(row: Row, state: State, icons: boolean): { text: string; tone: Tone; icon: IconId; invert?: boolean; tag?: string } {
  const { floor } = state;
  if (row.kind === "alert" && row.alert) {
    const age = minutesSince(row.alert.at, floor.now);
    const table = tableById(floor, row.alert.table);
    const tag = table ? `T${table.label}` : undefined;
    const { icon, invert } = alertIcon(row.alert, floor);
    return {
      text: `${tag ? `${tag} ` : ""}${row.alert.text}${age >= 1 && row.alert.kind !== "check-in" ? ` ${minutes(age)}` : ""}`,
      tone: row.alert.priority >= 3 ? "hot" : row.alert.priority === 2 ? "warm" : "cool",
      icon, invert, tag: icons ? undefined : tag,
    };
  }
  if (row.kind === "table") {
    const table = tableById(floor, row.table)!;
    const active = table.seats.length && table.state !== "open" && table.state !== "dirty";
    const parts = [`T${table.label}`, STATE_NAME[table.state]];
    if (active) parts.push(String(table.seats.length), minutes(minutesSince(table.seatedAt, floor.now)));
    return { text: parts.join(" · "), tone: table.state === "open" ? "dim" : "cool", icon: STATE_ICON[table.state] };
  }
  return { text: row.label, tone: row.unread ? "hot" : "cool", icon: row.icon };
}

function tileCells(table: Table, floor: Floor, x: number, y: number, w: number, h: number, focused: boolean): Cell[] {
  const alerts = floor.alerts.filter((alert) => alert.table === table.id);
  const urgent = alerts.some((alert) => alert.priority >= 3);
  const open = table.state === "open";
  const cells: Cell[] = [
    { kind: "rect", x, y, w, h, tone: urgent ? "hot" : open ? "dim" : "cool", line: urgent ? 3 : 1.5, r: table.shape === "round" ? 18 : 6 },
  ];
  if (focused) cells.push({ kind: "rect", x: x - 3, y: y - 3, w: w + 6, h: h + 6, tone: "hot", line: 1.5, r: table.shape === "round" ? 20 : 8 });
  cells.push({ kind: "label", text: table.label, x: x + 7, y: y + 22, size: 20, tone: urgent ? "hot" : open ? "cool" : "warm", bold: true });
  cells.push({ kind: "icon", icon: STATE_ICON[table.state], x: x + w - 24, y: y + 5, size: 19, tone: open ? "dim" : "cool" });
  // Badges: what makes this table special right now, most important first.
  const badges: Cell[] = [];
  const size = 17;
  const by = y + h - size - 9;
  let bx = x + 5;
  const push = (cell: (bx: number) => Cell) => {
    if (badges.length >= 3) return;
    badges.push(cell(bx));
    bx += size + 3;
  };
  for (const item of tableAllergens(table).filter((value) => value.severe)) push((cx) => allergenIcon(item.allergen, cx, by, size, true));
  if (table.orders.some((line) => line.status === "up")) push((cx) => ({ kind: "icon", icon: "cloche", x: cx, y: by, size, tone: "hot" }));
  for (const request of table.requests) push((cx) => ({ kind: "icon", icon: REQUEST_ICON[request.kind], x: cx, y: by, size, tone: "hot" }));
  for (const seat of table.seats) for (const tag of seat.tags) {
    if (tag === "birthday" || tag === "vip" || tag === "anniversary" || tag === "kid") push((cx) => ({ kind: "icon", icon: TAG_ICON[tag], x: cx, y: by, size, tone: "warm" }));
  }
  const booked = floor.reservations.find((item) => !item.arrived && item.table === table.id);
  if (booked && open) push((cx) => ({ kind: "icon", icon: "door", x: cx, y: by, size, tone: "warm" }));
  cells.push(...badges);
  if (table.seatedAt && !open && table.state !== "dirty") {
    const value = Math.min(1, minutesSince(table.seatedAt, floor.now) / 90);
    cells.push({ kind: "bar", x: x + 6, y: y + h - 6, w: w - 12, h: 3, value, tone: value > 0.8 ? "hot" : "cool" });
  }
  return cells;
}

function nowScreen(state: State): Hud {
  const { floor, ui } = state;
  const icons = ui.icons;
  const page = new Page(icons);
  const rows = homeRows(state);
  const start = windowStart(ui.cursor, rows.length);
  const visible = rows.slice(start, start + ROWS_VISIBLE);
  const focusRow = rows[ui.cursor];
  const focusTable = focusRow?.kind === "alert" ? focusRow.alert?.table : focusRow?.kind === "table" ? focusRow.table : undefined;

  const allergies = floor.alerts.filter((alert) => alert.kind === "allergy").length;
  const up = floor.alerts.filter((alert) => alert.kind === "food-up").length;
  const asks = floor.alerts.filter((alert) => alert.kind === "request" || alert.kind === "check-in").length;
  const arriving = floor.alerts.filter((alert) => alert.kind === "arriving").length;
  const seated = floor.tables.filter((table) => table.state !== "open" && table.state !== "dirty").length;

  page.add({ name: "header", content: one(`${floor.venue.name}${practice(state)}`, 320), brightness: 3, x: 16, y: 4, width: 324, height: 30 });

  const chips: { icon: IconId; label?: string; tone: Tone; invert?: boolean }[] = [];
  if (allergies) chips.push({ icon: "alert", label: String(allergies), tone: "hot" });
  if (up) chips.push({ icon: "cloche", label: String(up), tone: "hot" });
  if (asks) chips.push({ icon: "hand", label: String(asks), tone: "warm" });
  if (arriving) chips.push({ icon: "door", label: String(arriving), tone: "warm" });
  chips.push({ icon: "guests", label: `${seated}/${floor.tables.length}`, tone: "cool" });
  if (chips.length < 5) chips.push(linkChip(state));
  page.image("ico-status", 344, 2, 228, 32, chipCells(chips.slice(-4), 228, 32));

  // Floor map: up to 8 tables, 4 x 2.
  const map: Cell[] = [];
  floor.tables.slice(0, 8).forEach((table, index) => {
    const col = index % 4;
    const row = Math.floor(index / 4);
    map.push(...tileCells(table, floor, 5 + col * 67, 5 + row * 70, 60, 62, table.id === focusTable));
  });
  page.image("ico-map", 4, 36, 276, 146, map);

  // The list: icon + table in a gutter image, words in text boxes.
  const gutter: Cell[] = [];
  visible.forEach((row, index) => {
    const label = rowLabel(row, state, icons);
    const selected = start + index === ui.cursor;
    const y = index * 36;
    if (selected) gutter.push({ kind: "rect", x: 0, y: y + 4, w: 4, h: 28, tone: "hot", fill: true });
    gutter.push({ kind: "icon", icon: label.icon, x: 8, y: y + 7, size: 22, tone: selected ? "hot" : label.tone, ...(label.invert ? { invert: true } : {}) });
    if (label.tag) gutter.push({ kind: "label", text: label.tag, x: 34, y: y + 25, size: 16, tone: selected ? "hot" : "warm", bold: true });
    page.add({
      name: `row${index + 1}`,
      content: one(`${!icons && selected ? "> " : ""}${label.text}`, icons ? 238 : 540),
      brightness: selected ? 4 : Math.min(3, Math.max(1, label.tone === "hot" ? 3 : label.tone === "warm" ? 3 : label.tone === "cool" ? 2 : 1)),
      x: icons ? 322 : 16, y: 40 + index * 36, width: icons ? 250 : 552, height: 32,
    });
  });
  page.image("ico-rows", 286, 38, 34, 144, gutter);

  // Pane: the detail of the focused row, in words.
  page.add({ name: "pane", content: wrapText(paneFor(state, focusRow), 548, 2), brightness: focusRow?.kind === "alert" && focusRow.alert?.priority === 4 ? 4 : 3, x: 8, y: 186, width: 560, height: 64, border: true, padding: 4 });

  const alert = focusRow?.alert;
  nav(page, state, alert ? `Tap: ${primaryVerb(alert)} · Double-tap: exit` : "Tap: open · Double-tap: exit");
  return page.done();
}

function seatLine(seat: Seat): string {
  const parts: string[] = [];
  if (seat.name) parts.push(seat.name);
  for (const item of seat.restrictions) {
    parts.push(item.severity === "severe" ? `${ALLERGEN_NAME[item.allergen].toUpperCase()} (severe)` : item.severity === "avoid" ? `no ${ALLERGEN_NAME[item.allergen].toLowerCase()}` : `prefers no ${ALLERGEN_NAME[item.allergen].toLowerCase()}`);
  }
  for (const tag of seat.tags) parts.push(TAG_NAME[tag]);
  for (const note of seat.notes) parts.push(note);
  return `S${seat.n} ${parts.join(", ")}`;
}

function paneFor(state: State, row: Row | undefined): string {
  const { floor } = state;
  if (!row) return "";
  if (row.kind === "section") return row.label === "Notes" ? "Review notes or send a shift handover." : `Tap to open ${row.label.toLowerCase()}.`;
  const tableId = row.alert?.table ?? row.table;
  const table = tableById(floor, tableId);
  if (row.alert?.kind === "arriving") {
    const booking = floor.reservations.find((item) => `arriving:${item.id}` === row.alert?.id);
    if (booking) {
      const restrictions = booking.restrictions.map((item) => `${ALLERGEN_NAME[item.allergen]}${item.severity === "severe" ? " (severe)" : ""}`);
      return `${booking.name}, ${booking.guests} guests, table ${booking.table ?? "?"}. ${[...booking.tags.map((tag) => TAG_NAME[tag]), ...restrictions, ...booking.notes].join(", ")}`;
    }
  }
  if (row.alert && !table) return row.alert.text;
  if (!table) return "";
  const head = `T${table.label}${table.party ? ` ${table.party}` : ""} · ${STATE_NAME[table.state]}${table.seats.length ? ` · ${table.seats.length} guests` : ""}${table.seatedAt ? ` · ${minutes(minutesSince(table.seatedAt, floor.now))}` : ""}`;
  if (row.alert?.kind === "allergy") {
    const swap = row.alert.swapTo ? `Swap to ${dishName(floor, row.alert.swapTo)}. Verify with the kitchen.` : "No safe swap on the menu: ask the kitchen.";
    return `${row.alert.text}. ${swap}`;
  }
  const special = table.seats.filter((seat) => seat.restrictions.length || seat.tags.length || seat.notes.length).map((seat) => seatLine(seat));
  return `${head}${special.length ? `. ${special.join("; ")}` : ""}`;
}

// ---------------------------------------------------------------------------------------------------
// Table: the seat diagram with every guest's allergens and tags, the meal's progress, actions.

function seatDiagram(table: Table): Cell[] {
  const cells: Cell[] = [];
  const n = Math.max(table.seats.length, table.state === "open" ? table.capacity : 0);
  const top = Math.ceil(n / 2);
  const bottom = n - top;
  const round = table.shape === "round";
  cells.push({ kind: "rect", x: 44, y: 34, w: 184, h: 44, tone: "cool", line: 2, r: round ? 22 : 6 });
  // Inside the table: what the kitchen is doing for it.
  const firing = table.orders.filter((line) => line.status === "firing" || line.status === "sent").length;
  const up = table.orders.filter((line) => line.status === "up").length;
  const served = table.orders.filter((line) => line.status === "served").length;
  const inside: { icon: IconId; label: string; tone: Tone }[] = [];
  if (firing) inside.push({ icon: "fire", label: String(firing), tone: "warm" });
  if (up) inside.push({ icon: "cloche", label: String(up), tone: "hot" });
  if (served) inside.push({ icon: "eating", label: String(served), tone: "cool" });
  let ix = 136 - inside.length * 26;
  for (const item of inside) {
    cells.push({ kind: "icon", icon: item.icon, x: ix, y: 45, size: 20, tone: item.tone });
    cells.push({ kind: "label", text: item.label, x: ix + 23, y: 61, size: 16, tone: item.tone, bold: true });
    ix += 52;
  }
  const place = (index: number, count: number, y: number, seat: Seat | undefined, number: number) => {
    const span = 196;
    const x = 38 + Math.round(((index + 0.5) * span) / count) - 6;
    const severe = seat?.restrictions.some((item) => item.severity === "severe") ?? false;
    cells.push({ kind: "circle", x, y, r: 11, tone: severe ? "hot" : seat ? "warm" : "dim", line: 2, ...(severe ? { fill: true } : {}) });
    cells.push({ kind: "label", text: String(number), x, y: y + 6, size: 15, tone: seat ? "warm" : "dim", align: "center", bold: true, ...(severe ? { knock: true } : {}) });
    if (!seat) return;
    let bx = x + 15;
    const by = y - 9;
    const badge = (cell: Cell) => {
      if (bx > x + 15 + 19 * 2) return;
      cells.push(cell);
      bx += 19;
    };
    for (const item of seat.restrictions.filter((value) => value.severity !== "pref")) badge(allergenIcon(item.allergen, bx, by, 17, item.severity === "severe"));
    for (const tag of seat.tags) badge({ kind: "icon", icon: TAG_ICON[tag], x: bx, y: by, size: 17, tone: "warm" });
    if (seat.notes.length) badge({ kind: "icon", icon: "note", x: bx, y: by, size: 17, tone: "cool" });
  };
  for (let index = 0; index < top; index++) place(index, top, 16, table.seats[index], index + 1);
  for (let index = 0; index < bottom; index++) place(index, bottom, 96, table.seats[top + index], top + index + 1);

  const flow: IconId[] = ["seat", "ordered", "cloche", "hand", "paid", "dirty"];
  const next = dinerStep(table);
  flow.forEach((icon, index) => {
    const x = 10 + index * 44;
    const tone: Tone = index === next ? "hot" : index < next ? "cool" : "dim";
    if (index > 0) cells.push({ kind: "rect", x: x - 19, y: 128, w: 15, h: 1, tone: "dim", fill: true });
    if (index === next) cells.push({ kind: "rect", x: x - 4, y: 114, w: 28, h: 23, tone: "hot", line: 1.5, r: 5 });
    cells.push({ kind: "icon", icon, x, y: 116, size: 20, tone });
  });
  return cells;
}

function tableScreen(state: State): Hud {
  const { floor, ui } = state;
  const table = tableById(floor, ui.table);
  if (!table) return nowScreen(state);
  const page = new Page(ui.icons);
  heading(page, `Table ${table.label}${table.party ? ` · ${table.party}` : ""} · ${STATE_NAME[table.state]}`);
  page.image("ico-seats", 4, 34, 276, 138, seatDiagram(table));
  const next = DINER_STEPS[dinerStep(table)]!;
  const draft = table.orders.some(line => line.status === "draft");
  const waiting = table.orders.some(line => line.status === "firing" || line.status === "sent") && !table.orders.some(line => line.status === "up");
  const step = draft ? "Next: Review draft, then send" : waiting ? "Next: Wait for kitchen" : `Next: ${next.title}`;
  list(page, state, entries(state), 38, 33, ui.icons ? { x: 286, width: 280 } : {});
  const special = table.seats.filter((seat) => seat.restrictions.length || seat.tags.length).map((seat) => seatLine({ ...seat, notes: [] })).join("; ");
  const flow = ui.icons ? step : ["Seat", "Order", "Run food", "Check in", "Pay", "Reset"].map((name, i) => i === dinerStep(table) ? `[${name}]` : name).join(" > ");
  wordBlock(page, "service", [flow, special || `${table.seats.length} guests · ${table.orders.length} orders`, ...(ui.coach ? [`Coach: ${draft ? "Read back the dish, seat and dietary requests." : waiting ? "Keep guests informed. Run food only when ready." : next.what}`] : [])],
    172, special.includes("(severe)") ? 4 : 3);
  nav(page, state, "Tap: choose · Double-tap: back");
  return page.done();
}

// ---------------------------------------------------------------------------------------------------
// Interrupt: one alert takes the whole screen (a severe allergy).

function alertScreen(state: State): Hud {
  const { floor, ui } = state;
  const alert = currentAlert(state);
  if (!alert) return homeFor(state);
  const page = new Page(ui.icons);
  const table = tableById(floor, alert.table);
  const seat = table?.seats.find((item) => item.n === alert.seat);
  const dish = dishById(floor, alert.dish);
  const hit = seat?.restrictions.find((item) => dish?.allergens.includes(item.allergen));
  const where = floor.mode === "counter" ? `Seat ${alert.seat}` : `Table ${table?.label ?? "?"} · seat ${alert.seat ?? "?"}`;
  const severity = hit?.severity === "severe" ? "SEVERE" : "ALLERGY";
  page.add({ name: "header", content: one(`ALLERGY · ${where}`, 540), brightness: 4, x: 16, y: 4, width: 552, height: 30 });

  if (hit) {
    const severe = hit.severity === "severe";
    page.image("ico-big", 8, 40, 180, 144, [
      { kind: "icon", icon: ALLERGEN_ICON[hit.allergen], x: 40, y: 12, size: 96, tone: "hot", ...(severe ? { invert: true } : {}) },

    ]);
  }
  const swap = dishById(floor, alert.swapTo);
  const lines: { icon: IconId; text: string; brightness: number }[] = [
    { icon: "eating", text: dish ? dish.short : "This dish", brightness: 4 },
    { icon: "alert", text: hit ? `${severity}: ${ALLERGEN_NAME[hit.allergen]}` : alert.text, brightness: 4 },
    { icon: "swap", text: swap ? `Menu option: ${swap.short}` : "No menu alternative: ask kitchen", brightness: 3 },
    { icon: "guest", text: seat?.name ?? (seat ? `Seat ${seat.n}` : ""), brightness: 2 },
  ];
  const gutter: Cell[] = [];
  lines.forEach((line, index) => {
    gutter.push({ kind: "icon", icon: line.icon, x: 4, y: index * 36 + 7, size: 22, tone: line.brightness >= 4 ? "hot" : "cool" });
    page.add({ name: `row${index + 1}`, content: one(line.text, 330), brightness: line.brightness, x: ui.icons ? 232 : 16, y: 40 + index * 36, width: ui.icons ? 336 : 552, height: 32 });
  });
  page.image("ico-rows", 196, 38, 32, 144, gutter);
  page.add({ name: "pane", content: "Do not serve. Kitchen must verify ingredients and shared prep.", brightness: 3, x: 8, y: 192, width: 560, height: 56, border: true, padding: 4 });
  nav(page, state, "Tap: acknowledge only · Double-tap: back", "check");
  return page.done();
}

// Counter dashboard: the eight seats stay above the scrollable service list.
function counterScreen(state: State): Hud {
  const { floor, ui } = state;
  const page = new Page(ui.icons);
  const seats = floor.tables[0]?.seats ?? [];
  const clear = seats.filter((seat) => seat.done).length;
  const rows = counterRows(state);
  const where = rows[ui.cursor]?.open;
  heading(page, `${floor.venue.name}${practice(state)} · ${floor.course + 1}/${floor.courses.length} · ${clear}/${seats.length} clear`);
  const adjustments = courseSeats(floor, floor.course + 1);
  for (const side of [0, 1]) {
    const cells: Cell[] = [];
    seats.slice(side * 4, side * 4 + 4).forEach((seat, index) => {
      const x = 4 + index * 69, w = 63;
      const selected = where?.screen === "guest" && where.seat === seat.n;
      const adjustment = adjustments.find((item) => item.seat === seat.n);
      const tone: Tone = selected || adjustment?.hold ? "hot" : seat.done ? "dim" : "cool";
      cells.push({ kind: "rect", x, y: 3, w, h: 74, tone, line: selected ? 3 : 1.5, r: 6 });
      cells.push({ kind: "label", text: String(seat.n), x: x + 6, y: 23, size: 19, tone: "warm", bold: true });
      cells.push({ kind: "icon", icon: seat.done ? "check" : "nigiri", x: x + 38, y: 6, size: 20, tone: seat.done ? "cool" : "hot" });
      const badges = seat.restrictions.filter((item) => item.severity !== "pref").slice(0, 2);
      badges.forEach((item, i) => cells.push(allergenIcon(item.allergen, x + 4 + 20 * i, 33, 18, item.severity === "severe")));
      const trait = adjustment ? adjustment.hold ? "alert" : "swap" : seat.hand === "left" ? "lefthand" : seat.tags[0] ? TAG_ICON[seat.tags[0]] : undefined;
      if (trait) cells.push({ kind: "icon", icon: trait, x: x + 43, y: 33, size: 17, tone: adjustment?.hold ? "hot" : "warm" });
      const surname = (seat.name ?? "").split(" ").at(-1) ?? "";
      if (surname) cells.push({ kind: "label", text: one(surname, 54), x: x + w / 2, y: 67, size: 12, tone: "warm", align: "center" });
    });
    page.image(`ico-seats-${side}`, 4 + side * 284, 33, 280, 82, cells);
  }
  if (!ui.icons) {
    const status = (seat: Seat) => `S${seat.n} ${adjustments.some((item) => item.seat === seat.n && item.hold) ? "hold" : seat.done ? "clear" : "eating"}`;
    wordBlock(page, "seats", [seats.slice(0, 4).map(status).join(" · "), seats.slice(4, 8).map(status).join(" · ")], 36);
  }
  const chosen = list(page, state, rows, ui.icons ? 119 : 98, 34, { visible: 3 });
  if (chosen?.detail) put(page, "focus", chosen.detail, 224, chosen.detail.includes("severe") || chosen.detail.includes("hold") ? 4 : 2);
  else if (where?.screen === "course" && where.index === floor.course && !ui.icons) {
    put(page, "focus", `Out ${minutes(minutesSince(floor.courseAt, floor.now))} · ${clear} seats clear`, 221, 2);
  }
  // Put the list detail on its own row above the footer.
  nav(page, state, "Scroll: choose · Tap: open", "open", true);
  return page.done();
}

function courseScreen(state: State): Hud {
  const { floor, ui } = state;
  const i = ui.index ?? floor.course;
  const course = floor.courses[i];
  const dish = dishById(floor, course?.dish);
  if (!course || !dish) return homeFor(state);
  const page = new Page(ui.icons);
  heading(page, `${i + 1}/${floor.courses.length} · ${dish.name}${dish.out ? " · OUT" : ""}`);
  const x = ui.icons ? 48 : 16;
  const adjustments = courseSeats(floor, i);
  const holds = adjustments.filter((item) => item.hold);
  const plan = adjustments.length === 1 && adjustments[0]?.hold
    ? `S${adjustments[0].seat} HOLD: ${adjustments[0].hold}${adjustments[0].suggestion ? ` > ${adjustments[0].suggestion.short}` : ""}`
    : adjustments.length ? adjustments.map((item) => `S${item.seat} ${item.hold ? "HOLD" : item.swap?.short}`).join(" · ") : "No holds or swaps";
  const time = i === floor.course && floor.courseAt ? `Out ${minutes(minutesSince(floor.courseAt, floor.now))}` : i < floor.course ? "Served" : "Not served";
  const allergenNames = dish.allergens.map((id) => ALLERGEN_NAME[id]).join(", ") || "None listed";
  iconsForLines(page, 33, ["origin", "knife", "cloche", "chat"]);
  wordBlock(page, "details", [
    [dish.romaji, dish.origin, dish.season].filter(Boolean).join(" · "),
    `Prep: ${dish.prep ?? "Ask the chef"}`,
    `Serve: ${dish.serve ?? "Check with the chef"}`,
    dish.say ? `Say: "${dish.say}"` : " ",
  ], 33, 3, x);
  put(page, "allergens", `Contains: ${allergenNames}`, 145, 3, 1, x);
  put(page, "plan", plan, 172, holds.length ? 4 : 3, 1, x);
  put(page, "pace", `${time}${course.targetMinutes ? ` · Target ${course.targetMinutes}m` : ""}`, 199, 2, 1, x);
  put(page, "tip", ui.coach && dish.tip ? `Coach: ${dish.tip}` : " ", 226, 2, 1, x);
  const icons = dish.allergens.slice(0, 10).map((allergen, index) => allergenIcon(allergen, 4 + (index % 2) * 23, 3 + Math.floor(index / 2) * 20, 18, false));
  // A vertical badge occupies the same small column as the detail icons.
  if (icons.length) page.image("ico-allergens", 1, 149, 45, 20 * Math.ceil(icons.length / 2) + 2, icons);
  nav(page, state, "Scroll: courses · Tap: seats & actions", "swap", true);
  return page.done();
}

function guestScreen(state: State): Hud {
  const { floor, ui } = state;
  const table = tableById(floor, ui.table);
  const seat = table?.seats.find((item) => item.n === ui.seat);
  const page = new Page(ui.icons);
  heading(page, `${floor.mode === "floor" ? `Table ${table?.label ?? "?"} · ` : ""}Seat ${ui.seat ?? "?"}${seat?.name ? ` · ${seat.name}` : ""}`);
  if (!seat) {
    put(page, "empty", "Seat no longer assigned.", 52);
    footer(page, state, "Double-tap: back", 16);
    return page.done();
  }
  const severe = seat.restrictions.some((item) => item.severity === "severe");
  const tags = seat.tags.map((tag) => TAG_NAME[tag]).concat(seat.language ? [seat.language] : []);
  const restrictions = [...seat.restrictions].sort((a, b) => Number(b.severity === "severe") - Number(a.severity === "severe"));
  const restrictionText = restrictions.map((item) => `${ALLERGEN_NAME[item.allergen]} (${item.severity === "pref" ? "prefers no" : item.severity})`).join(", ");
  const prefs = [...(seat.prefs ?? []), ...(seat.hand === "left" ? ["Left-handed: angle nigiri left"] : seat.hand ? ["Right-handed"] : [])];
  const history = [seat.visits === undefined ? "" : `${seat.visits} visit${seat.visits === 1 ? "" : "s"}`,
    seat.lastVisit ? `Last: ${seat.lastVisit}` : "", seat.favorite ? `Favorite: ${seat.favorite}` : ""].filter(Boolean);
  const progress = floor.mode === "counter"
    ? `Course ${floor.course + 1}/${floor.courses.length}: ${seat.done ? "clear" : "eating"} · ${seat.pace ?? "steady"} pace` : STATE_NAME[table!.state];
  const notes = floor.notes.filter((item) => item.table === table?.id && item.seat === seat.n);
  const recent = notes[0]?.text ?? seat.notes.at(-1);
  const x = ui.icons ? 48 : 16;
  page.image("ico-guest", 12, 36, 30, 144, [
    ...seat.tags.slice(0, 2).map((tag, i): Cell => ({ kind: "icon", icon: TAG_ICON[tag], x: 5, y: i * 19, size: 19, tone: "warm" })),
    ...restrictions.slice(0, 2).map((item, i) => allergenIcon(item.allergen, 5, 41 + i * 20, 19, item.severity === "severe")),
    { kind: "icon", icon: seat.hand === "left" ? "lefthand" : floor.mode === "floor" ? "note" : "rice", x: 4, y: 105, size: 20, tone: "cool" },
  ]);
  const source = floor.mode === "floor" ? seat.notes.some((note) => /^Booking snapshot:/.test(note)) ? "Booking sample + host seat record" : "No booking record: ask this guest" : undefined;
  put(page, "tags", source ?? (tags.join(" · ") || "No guest tags"), 35, 2, 1, x);
  put(page, "restrictions", restrictionText || "No restrictions recorded", 63, severe ? 4 : 3, 2, x);
  wordBlock(page, "profile", [prefs.join(" · ") || (floor.mode === "floor" ? "Prior preferences: unknown" : "No preferences recorded"), history.join(" · ") || (floor.mode === "floor" ? "Prior visits: unknown" : "No visit history yet")], 118, 3, x);
  put(page, "progress", floor.mode === "floor" ? notes[0] ? `Staff note this shift: ${notes[0].text}` : "Preference not learned yet. Ask, then note it." : `${progress}${recent ? ` · Note: ${recent}` : ""}`, 172, 3, 2, x);
  const tip = seat.tags.includes("regular") ? "Greet by name; mention last visit's favorite."
    : seat.tags.includes("first") ? "Explain the pacing and how to eat each piece."
      : seat.hand === "left" ? "Angle the piece toward their left hand." : "Check their pace before serving again.";
  if (ui.coach) put(page, "tip", floor.mode === "floor" ? "Coach: Ask guest; check dietary needs with kitchen." : `Coach: ${tip}`, 226, 2, 1, x);
  nav(page, state, "Scroll: guests · Tap: actions & notes", "guest", true);
  return page.done();
}

function dishScreen(state: State): Hud {
  const { floor, ui } = state;
  const dish = dishById(floor, ui.subject);
  if (!dish) return simpleList(state, "Dish no longer available");
  const page = new Page(ui.icons);
  heading(page, `${dish.name}${dish.out ? " · OUT" : ""}`);
  page.image("ico-grid", 8, 40, 284, 144, ALLERGENS.flatMap((allergen, index): Cell[] => {
    const x = 4 + (index % 5) * 56, y = 2 + Math.floor(index / 5) * 70;
    const has = dish.allergens.includes(allergen);
    return [
      { kind: "icon", icon: ALLERGEN_ICON[allergen], x: x + 6, y: y + 3, size: 34, tone: has ? "hot" : "dim", invert: has },
      { kind: "label", text: ALLERGEN_SHORT[allergen], x: x + 23, y: y + 52, size: 12, tone: has ? "hot" : "dim", align: "center", bold: has },
    ];
  }));
  const x = ui.icons ? 304 : 16;
  put(page, "description", dish.description ?? dish.say ?? "No description recorded.", 42, 3, 3, x);
  put(page, "contains", `Contains: ${dish.allergens.map((id) => ALLERGEN_NAME[id]).join(", ") || "none listed"}`, 124, 4, 2, x);
  put(page, "pairing", dish.pairing ? `Pair: ${dish.pairing}` : "Check shared tools with the kitchen.", 186, 3, 1);
  if (ui.coach && dish.tip) put(page, "tip", `Coach: ${dish.tip}`, 216, 2, 1);
  nav(page, state, "Scroll: dishes · Tap: actions", "menu", true);
  return page.done();
}

function voiceScreen(state: State): Hud {
  const { floor, ui } = state;
  const page = new Page(ui.icons);
  const listening = ui.voice?.phase === "listening";
  const channel = channelById(floor, ui.voice?.channel);
  heading(page, channel ? `To ${channel.name}` : "Voice · Notes & team messages");
  page.image("ico-big", 16, 48, 110, 110, [
    { kind: "icon", icon: channel ? channelIcon(floor, channel.id) : "mic", x: 13, y: 10, size: 82, tone: "hot", invert: listening },
  ]);
  const x = ui.icons ? 148 : 16;
  put(page, "mic", listening ? "Listening..." : "Transcribing...", 53, 4, 1, x);
  const note = floor.mode === "counter" ? '"Note seat 3 prefers less rice"' : '"Note table 4 prefers the booth"';
  const example = floor.mode === "counter" ? '"Tell the back 2 more uni for seat 5"' : '"Tell the kitchen salmon for table 4"';
  put(page, "example", channel ? "Speak your message." : note, 96, 3, 1, x);
  if (!channel) put(page, "example2", example, 126, 3, 1, x);
  footer(page, state, listening ? "Release or tap to finish · Double-tap: cancel" : "Double-tap: cancel", 16);
  return page.done();
}

function confirmScreen(state: State, now: number): Hud {
  const { ui, floor } = state;
  const pending = ui.pending;
  if (!pending) return homeFor(state);
  const page = new Page(ui.icons);
  const { action } = pending;
  const message = action.type === "message";
  const large = ui.icons && action.text.length <= 95;
  const icon = message ? channelIcon(floor, action.channel) : "note";
  heading(page, message ? `To ${channelById(floor, action.channel)?.name ?? action.channel}` : `Note · ${noteWhere(action, floor)}`, large || !ui.icons ? 552 : 502);
  if (large) {
    page.image("ico-card", 16, 48, 105, 100, [{ kind: "icon", icon, x: 13, y: 9, size: 76, tone: "hot" }]);
  } else {
    page.image("ico-card", 526, 3, 40, 32, [{ kind: "icon", icon, x: 7, y: 3, size: 25, tone: "hot" }]);
  }
  put(page, "body", action.text, 41, 4, 5, large ? 142 : 16);
  const left = Math.max(0, Math.ceil((pending.until - now) / 1000));
  put(page, "countdown", `${ui.link === "live" || ui.link === "cloud" ? "Queue" : message ? "Send" : "Save"} in ${left}s`, 179, 3);
  put(page, "voice-controls", 'Say "yes" now or "cancel" to stop.', 216, 2);
  strip(page, state, [{ gesture: "tap", does: "check" }, { gesture: "double", does: "back" }]);
  put(page, "footer", "Tap: confirm · Double-tap: cancel", 254, 2, 1, ui.icons ? 218 : 16);
  return page.done();
}

function age(at: number, now: number): string {
  const minutesAgo = minutesSince(at, now);
  return minutesAgo === 0 ? "now" : `${minutes(minutesAgo)} ago`;
}

function messagesScreen(state: State): Hud {
  const { floor } = state;
  const page = new Page(state.ui.icons);
  const rows = entries(state);
  const messages = orderedMessages(floor);
  const newCount = unreadCount(floor);
  const queued = state.ui.queue.filter((item) => item.action.type === "message").length;
  heading(page, `Messages · ${newCount} new${queued ? ` · ${queued} queued` : ""}`);
  list(page, state, rows.map((row, index) => {
    const item = messages[index - 1];
    if (!item) return row;
    return { ...row, label: `${channelById(floor, item.channel)?.name ?? item.channel} · ${messageStatus(item)} · ${age(item.at, floor.now)}: ${item.text}` };
  }), 42, 35, { dual: true });
  const message = messages[state.ui.cursor - 1];
  put(page, "focus", message ? message.text : messages.length ? "Pick a channel, then speak." : "No team messages yet.", 189, 3, 2);
  nav(page, state, message?.dir === "in" ? "Tap: read or reply · Double-tap: back" : "Tap: open · Double-tap: back");
  return page.done();
}

function replyScreen(state: State): Hud {
  const { floor, ui } = state;
  const item = floor.messages.find((message) => message.id === ui.subject);
  if (!item) return simpleList(state, "Message no longer available");
  const page = new Page(ui.icons);
  const channel = channelById(floor, item.channel);
  heading(page, `${item.dir === "out" ? "To " : ""}${channel?.name ?? item.channel} · ${messageStatus(item)} · ${age(item.at, floor.now)}`);
  page.image("ico-message", 12, 34, 30, 30, [{ kind: "icon", icon: channelIcon(floor, item.channel), x: 3, y: 3, size: 23, tone: "warm" }]);
  const x = ui.icons ? 48 : 16;
  const text = `${item.from ? item.from + ": " : ""}${item.text}`;
  const body = paragraph(text, W - x - 8, 4);
  const lines = Math.max(1, body.split("\n").length);
  put(page, "message", text, 35, 4, lines, x);
  const y = 39 + 27 * lines;
  const rows = entries(state);
  if (rows.length) list(page, state, rows, y, 31, { visible: Math.min(4, Math.floor((251 - y) / 31)) });
  nav(page, state, rows.length ? "Tap: choose · Double-tap: back" : "Double-tap: back", "chat");
  return page.done();
}

function messageBody(state: State): Hud {
  const { floor, ui } = state;
  const message = floor.messages.find((item) => item.id === ui.subject);
  if (!message) return simpleList(state, "Message no longer available");
  const page = new Page(ui.icons);
  const pages = messagePages(message.text);
  const index = Math.min(pages.length - 1, ui.index ?? 0);
  heading(page, `${channelById(floor, message.channel)?.name ?? message.channel} · ${index + 1}/${pages.length}`);
  wordBlock(page, "message", pages[index] ?? [""], 42, 4);
  footer(page, state, "Scroll: pages · Double-tap: back", 16);
  return page.done();
}

function guestFacts(state: State): Hud {
  const page = new Page(state.ui.icons);
  const pages = messagePages(guestRecordText(state));
  const index = Math.min(pages.length - 1, state.ui.index ?? 0);
  heading(page, `Guest record · ${index + 1}/${pages.length}`);
  wordBlock(page, "facts", pages[index] ?? ["Not recorded"], 42, 3);
  footer(page, state, "Scroll: pages · Double-tap: back", 16);
  return page.done();
}

function coachCard(state: State): Hud {
  const { ui } = state;
  const section = coachSections(state.floor.mode)[ui.section ?? 0] ?? coachSections(state.floor.mode)[0]!;
  const index = ui.index ?? 0;
  const card = section.cards[index];
  if (!card) return simpleList(state, "No coach card");
  const page = new Page(ui.icons);
  heading(page, `${section.title} · ${index + 1}/${section.cards.length}`);
  page.image("ico-card", 16, 42, 80, 82, [{ kind: "icon", icon: "coach", x: 10, y: 8, size: 58, tone: "hot" }]);
  const x = ui.icons ? 108 : 16;
  put(page, "topic", card.title, 42, 4, 1, x);
  put(page, "what", card.what, 76, 3, 2, x);
  if (card.say) put(page, "say", `${section.title === "Phrases" ? "Sounds like" : "Say"}: ${card.say}`, 138, 3, 2);
  if (card.why) put(page, "why", `Why: ${card.why}`, 194, 2, 2);
  strip(page, state, [{ gesture: "swipe", does: "coach" }, { gesture: "double", does: "back" }]);
  footer(page, state, "Scroll: cards · Double-tap: back");
  return page.done();
}

const TITLES: Partial<Record<Screen, string>> = {
  "course-actions": "Course · Seats & actions", "guest-actions": "Guest actions", "dish-actions": "Dish actions",
  channels: "New message · Pick a channel", notes: "Shift & seat notes", menu: "Menu", coach: "Coach",
  settings: "Settings", allergens: "Pick a restriction", severity: "How serious?", tags: "Pick a guest tag",
  guests: "Guests", requests: "Add request", "party-size": "How many guests?", "order-seats": "Order · Pick a seat",
};

function simpleList(state: State, customTitle?: string): Hud {
  const { floor, ui } = state;
  const page = new Page(ui.icons);
  const rows = entries(state);
  const context = ui.screen === "guest-actions" ? ` · Seat ${ui.seat}` : ui.screen === "severity" ? ` · ${ALLERGEN_NAME[ui.subject as AllergenId] ?? ""}` : "";
  heading(page, `${customTitle ?? TITLES[ui.screen] ?? "Omotenashi"}${context}`);
  const selected = list(page, state, rows, 42, 35);
  if (selected?.detail) put(page, "detail", selected.detail, 188, 3, 2);
  else if (ui.screen === "notes") {
    const note = floor.notes.find((item) => item.id === selected?.key);
    const seat = tableById(floor, ui.table)?.seats.find((guest) => guest.n === ui.seat);
    const text = note ? `${age(note.at, floor.now)} · ${note.text}` : ui.seat ? (seat?.notes.join("; ") || "No notes yet.") : floor.notes.length ? "Share a summary of this shift." : "No notes yet. Hold and say a note.";
    put(page, "detail", text, 188, 3, 2);
  } else if (!rows.length) put(page, "empty", "Nothing here yet.", 53, 2);
  nav(page, state, !selected || (!selected.action && !selected.open && !selected.command) ? "Double-tap: back" : "Tap: choose · Double-tap: back", selected?.icon);
  return page.done();
}

function noteScreen(state: State): Hud {
  const note = state.floor.notes.find((item) => item.id === state.ui.subject);
  if (!note) return simpleList(state, "Note no longer available");
  const page = new Page(state.ui.icons);
  heading(page, `Note · ${noteWhere(note, state.floor)}`);
  put(page, "age", age(note.at, state.floor.now), 42, 2);
  put(page, "body", note.text, 78, 4, 5);
  footer(page, state, "Double-tap: back", 16);
  return page.done();
}

function homeFor(state: State): Hud {
  return state.floor.mode === "counter" ? counterScreen(state) : nowScreen(state);
}

/** The whole screen for the current state. The clock also drives the three-second voice countdown. */
export function hudFor(state: State, now = state.floor.now): Hud {
  switch (state.ui.screen) {
    case "now": return nowScreen(state);
    case "counter": return counterScreen(state);
    case "table": return tableScreen(state);
    case "alert": return alertScreen(state);
    case "voice": return voiceScreen(state);
    case "confirm": return confirmScreen(state, now);
    case "course": return courseScreen(state);
    case "guest": return guestScreen(state);
    case "dish": return dishScreen(state);
    case "messages": return messagesScreen(state);
    case "replies": return replyScreen(state);
    case "message-body": return messageBody(state);
    case "guest-facts": return guestFacts(state);
    case "note": return noteScreen(state);
    case "coach-card": return coachCard(state);
    default: return simpleList(state);
  }
}
