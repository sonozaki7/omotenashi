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
  REQUEST_NAME,
  TAG_NAME,
  type Action,
  type Alert,
  type AllergenId,
  type Floor,
  type Seat,
  type Table,
} from "../../../shared/contract";
import {
  currentCourseDish,
  dishById,
  dishName,
  minutesSince,
  primaryVerb,
  stageOf,
  tableAllergens,
  tableById,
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
import {
  COUNTER_NEXT,
  COUNTER_SEATS,
  COUNTER_SETTINGS,
  ROWS_VISIBLE,
  SETTINGS,
  currentAlert,
  homeRows,
  tableActions,
  windowStart,
  type Row,
  type SettingId,
  type State,
} from "./model";
import { pxTruncate, wrapText } from "./textfit";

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
    this.text.push({ ...box, id: this.text.length + 1 });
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

const one = (text: string, maxPx: number) => pxTruncate(text.replace(/\s+/g, " ").trim(), maxPx);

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
    x += 40;
    cues = cues.filter((cue) => cue.gesture !== "hold");
  }
  for (const cue of cues) {
    cells.push({ kind: "icon", icon: cue.gesture, x, y: 5, size: 22, tone: "cool" });
    cells.push({ kind: "icon", icon: cue.does, x: x + 25, y: 5, size: 22, tone: "hot" });
    x += 47 + 18;
  }
  return cells;
}

function linkChip(state: State): { icon: IconId; tone: Tone } {
  return state.ui.link === "live" ? { icon: "live", tone: "cool" } : state.ui.link === "offline" ? { icon: "offline", tone: "hot" } : { icon: "sample", tone: "dim" };
}

/** The gesture strip: bottom-left, with the live-mic tile first when hands-free. */
function strip(page: Page, state: State, cues: Cue[]): void {
  page.image("ico-strip", 6, 252, 208, 34, cueCells(cues, state.ui.handsFree));
}

/** The hint in the footer: spoken words when hands-free, ring words otherwise. */
function hint(state: State, ring: string, voice: string): string {
  return state.ui.handsFree ? voice : ring;
}

/** Footer: a flash (what just happened) wins over the hint. */
function footer(page: Page, state: State, hint: string, x = 316, width = 252): void {
  const flash = state.ui.flash?.text;
  const undo = state.ui.undo ? " · 2x tap: undo" : "";
  const text = flash ? `${flash}${undo}` : hint;
  page.add({ name: "footer", content: one(text, width - 4), brightness: flash ? 4 : 2, x, y: 254, width, height: 30 });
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

const SETTING_ICON: Record<SettingId, IconId> = { floor: "table", counter: "nigiri", listen: "mic", icons: "words", restart: "undo" };

function settingLabel(id: SettingId, state: State): string {
  switch (id) {
    case "floor": return "Diner floor";
    case "counter": return "Omakase counter";
    case "listen": return state.ui.handsFree ? "Hands-free: on" : "Hands-free: off";
    case "icons": return state.ui.icons ? "Words only" : "Icons on";
    case "restart": return "Restart sample";
  }
}

function rowLabel(row: Row, state: State, icons: boolean): { text: string; tone: Tone; icon: IconId; invert?: boolean; tag?: string } {
  const { floor } = state;
  if (row.kind === "alert") {
    const age = minutesSince(row.alert.at, floor.now);
    const table = tableById(floor, row.alert.table);
    const tag = table ? `T${table.label}` : undefined;
    const prefix = icons || !tag ? "" : `${tag} `;
    const { icon, invert } = alertIcon(row.alert, floor);
    return {
      text: `${prefix}${row.alert.text}${age >= 1 && row.alert.kind !== "check-in" ? ` ${minutes(age)}` : ""}`,
      tone: row.alert.priority >= 3 ? "hot" : row.alert.priority === 2 ? "warm" : "cool",
      icon,
      ...(invert ? { invert } : {}),
      ...(tag ? { tag } : {}),
    };
  }
  if (row.kind === "table") {
    const table = tableById(floor, row.table)!;
    const guests = table.seats.length;
    const since = minutesSince(table.seatedAt, floor.now);
    const parts = [STATE_NAME[table.state]];
    if (guests && table.state !== "open" && table.state !== "dirty") parts.push(`${guests}`);
    if (table.seatedAt && table.state !== "open" && table.state !== "dirty") parts.push(minutes(since));
    return { text: `${icons ? "" : `T${table.label} `}${parts.join(" · ")}`, tone: table.state === "open" ? "dim" : "cool", icon: STATE_ICON[table.state], tag: `T${table.label}` };
  }
  return { text: settingLabel(row.id, state), tone: "dim", icon: SETTING_ICON[row.id] };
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
  const rows = homeRows(floor);
  const start = windowStart(ui.cursor, rows.length);
  const visible = rows.slice(start, start + ROWS_VISIBLE);
  const focusRow = rows[ui.cursor];
  const focusTable = focusRow?.kind === "alert" ? focusRow.alert.table : focusRow?.kind === "table" ? focusRow.table : undefined;

  const allergies = floor.alerts.filter((alert) => alert.kind === "allergy").length;
  const up = floor.alerts.filter((alert) => alert.kind === "food-up").length;
  const asks = floor.alerts.filter((alert) => alert.kind === "request" || alert.kind === "check-in").length;
  const arriving = floor.alerts.filter((alert) => alert.kind === "arriving").length;
  const seated = floor.tables.filter((table) => table.state !== "open" && table.state !== "dirty").length;

  page.add({ name: "header", content: one(`${floor.venue.name} · ${floor.venue.section}${icons ? "" : ` · ${seated}/${floor.tables.length} seated`}`, 320), brightness: 3, x: 16, y: 4, width: 324, height: 30 });

  const chips: { icon: IconId; label?: string; tone: Tone; invert?: boolean }[] = [];
  if (allergies) chips.push({ icon: "alert", label: String(allergies), tone: "hot" });
  if (up) chips.push({ icon: "cloche", label: String(up), tone: "hot" });
  if (asks) chips.push({ icon: "hand", label: String(asks), tone: "warm" });
  if (arriving) chips.push({ icon: "door", label: String(arriving), tone: "warm" });
  chips.push({ icon: "guests", label: `${seated}/${floor.tables.length}`, tone: "cool" });
  chips.push(linkChip(state));
  page.image("ico-status", 344, 2, 228, 32, chipCells(chips, 228, 32));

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
      content: one(`${!icons && selected ? "> " : ""}${label.text}`, icons ? 218 : 270),
      brightness: selected ? 4 : Math.min(3, Math.max(1, label.tone === "hot" ? 3 : label.tone === "warm" ? 3 : label.tone === "cool" ? 2 : 1)),
      x: icons ? 350 : 290, y: 40 + index * 36, width: icons ? 222 : 282, height: 32,
    });
  });
  page.image("ico-rows", 286, 38, 64, 144, gutter);

  // Pane: the detail of the focused row, in words.
  page.add({ name: "pane", content: wrapText(paneFor(state, focusRow), 548, 2), brightness: focusRow?.kind === "alert" && focusRow.alert.priority === 4 ? 4 : 3, x: 8, y: 186, width: 560, height: 64, border: true, padding: 4 });

  // When icons are off, the map is gone: the pane above still names the focused table, and every row
  // starts with its table number.
  const verb = focusRow?.kind === "alert" ? primaryVerb(focusRow.alert) : focusRow?.kind === "table" ? "Open" : focusRow ? settingLabel(focusRow.id, state) : "";
  const doesIcon: IconId = focusRow?.kind === "alert" ? (focusRow.alert.swapTo ? "swap" : focusRow.alert.kind === "food-up" ? "cloche" : "check") : "open";
  strip(page, state, [{ gesture: "tap", does: doesIcon }, { gesture: "hold", does: "mic" }, { gesture: "double", does: "back" }]);
  footer(page, state, hint(state, `Tap: ${verb}`, focusRow?.kind === "alert" ? `Say "yes": ${verb}` : `Say "table 4 ..." · "yes"`), icons ? 218 : 16, icons ? 350 : 552);
  return page.done();
}

function seatLine(seat: Seat, _floor?: Floor): string {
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
  if (row.kind === "setting") {
    return row.id === "restart" ? "Start the sample service again from the top." : row.id === "icons" ? "Switch between icons and words-only screens." : "Switch the glasses to the other room.";
  }
  const tableId = row.kind === "alert" ? row.alert.table : row.table;
  const table = tableById(floor, tableId);
  if (row.kind === "alert" && row.alert.kind === "arriving") {
    const booking = floor.reservations.find((item) => `arriving:${item.id}` === row.alert.id);
    if (booking) {
      const restrictions = booking.restrictions.map((item) => `${ALLERGEN_NAME[item.allergen]}${item.severity === "severe" ? " (severe)" : ""}`);
      return `${booking.name}, ${booking.guests} guests, table ${booking.table ?? "?"}. ${[...booking.tags.map((tag) => TAG_NAME[tag]), ...restrictions, ...booking.notes].join(", ")}`;
    }
  }
  if (row.kind === "alert" && !table) return row.alert.text;
  if (!table) return "";
  const head = `T${table.label}${table.party ? ` ${table.party}` : ""} · ${STATE_NAME[table.state]}${table.seats.length ? ` · ${table.seats.length} guests` : ""}${table.seatedAt ? ` · ${minutes(minutesSince(table.seatedAt, floor.now))}` : ""}`;
  if (row.kind === "alert" && row.alert.kind === "allergy") {
    const swap = row.alert.swapTo ? `Tap swaps to ${dishName(floor, row.alert.swapTo)} and tells the kitchen.` : "No safe swap on the menu: ask the kitchen.";
    return `${row.alert.text}. ${swap}`;
  }
  const special = table.seats.filter((seat) => seat.restrictions.length || seat.tags.length || seat.notes.length).map((seat) => seatLine(seat, floor));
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

  // The meal, left to right: seated, ordered, eating, check, paid.
  const flow: IconId[] = ["guests", "ordered", "eating", "bill", "paid"];
  const stage = stageOf(table);
  flow.forEach((icon, index) => {
    const x = 18 + index * 52;
    const step = index + 1;
    const tone: Tone = step === stage ? "hot" : step < stage ? "cool" : "dim";
    if (index > 0) cells.push({ kind: "rect", x: x - 28, y: 133, w: 24, h: 1, tone: step <= stage ? "cool" : "dim", fill: true });
    if (step === stage) cells.push({ kind: "rect", x: x - 4, y: 118, w: 28, h: 26, tone: "hot", line: 1.5, r: 5 });
    cells.push({ kind: "icon", icon, x, y: 121, size: 20, tone });
  });
  return cells;
}

function tableScreen(state: State): Hud {
  const { floor, ui } = state;
  const icons = ui.icons;
  const table = tableById(floor, ui.table);
  const page = new Page(icons);
  if (!table) return nowScreen(state);
  const actions = tableActions(floor, table.id);
  page.add({ name: "header", content: one(`Table ${table.label}${table.party ? ` · ${table.party}` : ""}${icons ? "" : ` · ${STATE_NAME[table.state]}`}`, 320), brightness: 4, x: 16, y: 4, width: 324, height: 30 });
  const chips: { icon: IconId; label?: string; tone: Tone }[] = [];
  if (table.seats.length) chips.push({ icon: "guests", label: String(table.seats.length), tone: "cool" });
  if (table.seatedAt && table.state !== "open") chips.push({ icon: "clock", label: minutes(minutesSince(table.seatedAt, floor.now)), tone: "cool" });
  chips.push({ icon: STATE_ICON[table.state], tone: "warm" });
  page.image("ico-status", 344, 2, 228, 32, chipCells(chips, 228, 32));
  page.image("ico-seats", 4, 36, 276, 146, seatDiagram(table));

  const gutter: Cell[] = [];
  actions.forEach((item, index) => {
    const selected = index === ui.cursor;
    const y = index * 36;
    if (selected) gutter.push({ kind: "rect", x: 0, y: y + 4, w: 4, h: 28, tone: "hot", fill: true });
    gutter.push({ kind: "icon", icon: item.icon, x: 10, y: y + 7, size: 22, tone: selected ? "hot" : "cool" });
    page.add({ name: `row${index + 1}`, content: one(`${!icons && selected ? "> " : ""}${item.verb}`, icons ? 236 : 270), brightness: selected ? 4 : 2, x: icons ? 324 : 290, y: 40 + index * 36, width: icons ? 248 : 282, height: 32 });
  });
  page.image("ico-rows", 286, 38, 36, 144, gutter);

  const special = table.seats.filter((seat) => seat.restrictions.length || seat.tags.length || seat.notes.length).map((seat) => seatLine(seat, floor));
  page.add({ name: "pane", content: wrapText(special.length ? special.join("; ") : table.state === "open" ? "Open table. Hold and say \"seat four\"." : "No allergies or notes. Hold to add one.", 548, 2), brightness: special.some((line) => line.includes("(severe)")) ? 4 : 3, x: 8, y: 186, width: 560, height: 64, border: true, padding: 4 });
  const chosen = actions[ui.cursor];
  strip(page, state, [{ gesture: "tap", does: chosen?.icon === "mic" ? "mic" : (chosen?.icon as IconId | undefined) ?? "check" }, { gesture: "hold", does: "mic" }, { gesture: "double", does: "back" }]);
  footer(page, state, hint(state, chosen ? `Tap: ${chosen.verb}` : "Hold: talk · 2x tap: back", chosen ? `Say "yes": ${chosen.verb} · "back"` : `Say "back"`), icons ? 218 : 16, icons ? 350 : 552);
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
  page.add({ name: "header", content: one(`ALLERGY · ${where}`, 540), brightness: 4, x: 16, y: 4, width: 552, height: 30 });

  if (hit) {
    const severe = hit.severity === "severe";
    page.image("ico-big", 8, 40, 180, 144, [
      { kind: "icon", icon: ALLERGEN_ICON[hit.allergen], x: 40, y: 12, size: 96, tone: "hot", ...(severe ? { invert: true } : {}) },
      { kind: "label", text: severe ? "SEVERE" : "AVOID", x: 88, y: 142, size: 18, tone: "hot", align: "center", bold: true },
    ]);
  }
  const swap = dishById(floor, alert.swapTo);
  const lines: { icon: IconId; text: string; brightness: number }[] = [
    { icon: "eating", text: dish ? dish.short : "This dish", brightness: 4 },
    { icon: "alert", text: hit ? `contains ${ALLERGEN_NAME[hit.allergen].toLowerCase()}` : alert.text, brightness: 4 },
    { icon: "swap", text: swap ? `Swap to ${swap.short}` : "No safe swap: ask the chef", brightness: 3 },
    { icon: "guest", text: seat ? seatLine(seat, floor) : "", brightness: 2 },
  ];
  const gutter: Cell[] = [];
  lines.forEach((line, index) => {
    gutter.push({ kind: "icon", icon: line.icon, x: 4, y: index * 36 + 7, size: 22, tone: line.brightness >= 4 ? "hot" : "cool" });
    page.add({ name: `row${index + 1}`, content: one(line.text, 330), brightness: line.brightness, x: ui.icons ? 232 : 16, y: 40 + index * 36, width: ui.icons ? 336 : 552, height: 32 });
  });
  page.image("ico-rows", 196, 38, 32, 144, gutter);
  page.add({ name: "pane", content: swap ? "Yes (or tap): swap the dish and tell the kitchen on Telegram." : "Yes (or tap): got it. The kitchen already has the ticket.", brightness: 3, x: 8, y: 192, width: 560, height: 56, border: true, padding: 4 });
  strip(page, state, [{ gesture: "tap", does: swap ? "swap" : "check" }, { gesture: "hold", does: "mic" }, { gesture: "double", does: "back" }]);
  footer(page, state, hint(state, swap ? "Tap: swap + tell kitchen" : "Tap: got it", swap ? `Say "yes": swap · "skip"` : `Say "yes" · "skip"`), ui.icons ? 218 : 16, ui.icons ? 350 : 552);
  return page.done();
}

// ---------------------------------------------------------------------------------------------------
// Counter (omakase): eight seats, the course now, the course next, the guest under the cursor.

function counterSeatCells(seats: Seat[], offset: number, state: State): Cell[] {
  const cells: Cell[] = [];
  const { floor, ui } = state;
  const next = floor.courses[floor.course + 1];
  seats.forEach((seat, index) => {
    const x = 4 + index * 69;
    const w = 63;
    const selected = ui.seatCursor === offset + index;
    const nextDish = currentCourseDish(floor, seat, 1);
    const unsafe = nextDish ? nextDish.allergens.some((allergen) => seat.restrictions.some((item) => item.allergen === allergen && item.severity !== "pref")) : false;
    cells.push({ kind: "rect", x, y: 4, w, h: 94, tone: selected ? "hot" : unsafe ? "hot" : seat.done ? "dim" : "cool", line: selected ? 3 : unsafe ? 2 : 1.5, r: 7 });
    cells.push({ kind: "label", text: String(seat.n), x: x + 6, y: 24, size: 19, tone: selected ? "hot" : "warm", bold: true });
    cells.push({ kind: "icon", icon: seat.done ? "check" : "nigiri", x: x + w - 25, y: 7, size: 20, tone: seat.done ? "cool" : "hot" });
    let bx = x + 4;
    for (const item of seat.restrictions.filter((value) => value.severity !== "pref").slice(0, 2)) {
      cells.push(allergenIcon(item.allergen, bx, 34, 20, item.severity === "severe"));
      bx += 23;
    }
    if (next && seat.swaps[next.id]) {
      cells.push({ kind: "icon", icon: "swap", x: x + w - 22, y: 34, size: 18, tone: "warm" });
    }
    let tx = x + 4;
    for (const tag of seat.tags.slice(0, 2)) {
      cells.push({ kind: "icon", icon: TAG_ICON[tag], x: tx, y: 58, size: 18, tone: "warm" });
      tx += 21;
    }
    if (seat.pace === "slow" || seat.pace === "fast") {
      cells.push({ kind: "icon", icon: "pace", x: x + w - 22, y: 58, size: 18, tone: "cool" });
    }
    const surname = (seat.name ?? "").split(" ").pop() ?? "";
    if (surname) cells.push({ kind: "label", text: surname.slice(0, 7), x: x + w / 2, y: 92, size: 12, tone: selected ? "hot" : "cool", align: "center" });
  });
  return cells;
}

function counterScreen(state: State): Hud {
  const { floor, ui } = state;
  const icons = ui.icons;
  const page = new Page(icons);
  const counter = floor.tables[0];
  const seats = counter?.seats ?? [];
  const course = floor.courses[floor.course];
  const next = floor.courses[floor.course + 1];
  const nowDish = dishById(floor, course?.dish);
  const nextDish = dishById(floor, next?.dish);
  const clear = seats.filter((seat) => seat.done).length;
  const since = minutesSince(floor.courseAt, floor.now);
  page.add({ name: "header", content: one(`${floor.course + 1}/${floor.courses.length} · ${nowDish?.short ?? "Done"} · ${clear}/${seats.length} clear · ${minutes(since)}`, 540), brightness: 3, x: 16, y: 4, width: 552, height: 30 });

  page.image("ico-seats-a", 4, 36, 284, 102, counterSeatCells(seats.slice(0, 4), 0, state));
  page.image("ico-seats-b", 288, 36, 284, 102, counterSeatCells(seats.slice(4, COUNTER_SEATS), 4, state));

  // Rows: now, next (with swaps), the selected guest or action.
  const swaps = next ? seats.filter((seat) => seat.swaps[next.id]).map((seat) => `S${seat.n} ${dishName(floor, seat.swaps[next.id])}`) : [];
  const unsafe = next ? floor.alerts.filter((alert) => alert.kind === "allergy" && alert.id.startsWith(`allergy:${next.id}:`)) : [];
  const nowLine = nowDish ? `${nowDish.short}: ${nowDish.say ?? ""}` : "Service done";
  const nextLine = nextDish
    ? `Next ${nextDish.short}${swaps.length ? ` · ${swaps.join(", ")}` : ""}${unsafe.length ? ` · ${unsafe.map((alert) => `S${alert.seat}!`).join(" ")}` : ""}`
    : "Last course";
  let thirdIcon: IconId = "guest";
  let third: string;
  let notes = "";
  if (ui.seatCursor === COUNTER_NEXT) {
    thirdIcon = "next";
    third = nextDish ? `> Plate ${nextDish.short} for ${seats.length}` : "> Last course";
    notes = clear === seats.length ? "All clear. Tap plates the next course; swaps go to the board." : `${seats.length - clear} still eating. You can still plate.`;
  } else if (ui.seatCursor === COUNTER_SETTINGS) {
    thirdIcon = "gear";
    third = "> Settings";
    notes = "Room, icons or words, restart the sample.";
  } else {
    const seat = seats[ui.seatCursor];
    third = seat ? `${seat.name ?? `Seat ${seat.n}`}${seat.tags.length ? ` · ${seat.tags.map((tag) => TAG_NAME[tag]).join(", ")}` : ""}` : "";
    const restrictions = seat?.restrictions.map((item) => `${ALLERGEN_NAME[item.allergen].toUpperCase()}${item.severity === "severe" ? " severe" : ""}`) ?? [];
    notes = [...restrictions, ...(seat?.notes ?? [])].join(" · ") || "No notes. Hold to add one.";
  }
  const rows = [
    { icon: "nigiri" as IconId, text: nowLine, brightness: 3 },
    { icon: (unsafe.length ? "alert" : "next") as IconId, text: nextLine, brightness: unsafe.length ? 4 : 2 },
    { icon: thirdIcon, text: third, brightness: 4 },
  ];
  const gutter: Cell[] = [];
  rows.forEach((row, index) => {
    gutter.push({ kind: "icon", icon: row.icon, x: 6, y: index * 28 + 3, size: 22, tone: row.brightness >= 4 ? "hot" : "cool" });
    page.add({ name: `row${index + 1}`, content: one(row.text, icons ? 520 : 548), brightness: row.brightness, x: icons ? 44 : 16, y: 140 + index * 28, width: icons ? 528 : 552, height: 28 });
  });
  page.image("ico-rows", 6, 140, 34, 84, gutter);
  page.add({ name: "pane", content: one(notes, 540), brightness: notes.includes("severe") ? 4 : 2, x: 16, y: 224, width: 552, height: 28 });
  const tapDoes: IconId = ui.seatCursor === COUNTER_NEXT ? "next" : ui.seatCursor === COUNTER_SETTINGS ? "open" : "check";
  strip(page, state, [{ gesture: "tap", does: tapDoes }, { gesture: "hold", does: "mic" }, { gesture: "swipe", does: "guest" }]);
  const ring = ui.seatCursor === COUNTER_NEXT ? "Tap: next course" : ui.seatCursor === COUNTER_SETTINGS ? "Tap: settings" : `Tap: S${ui.seatCursor + 1} ${seats[ui.seatCursor]?.done ? "eating" : "clear"}`;
  const eating = seats.find((seat) => !seat.done);
  const voice = eating ? `Say "seat ${eating.n} done" · "next course"` : `Say "next course" or call the dish`;
  footer(page, state, hint(state, ring, voice), icons ? 218 : 16, icons ? 350 : 552);
  return page.done();
}

// ---------------------------------------------------------------------------------------------------
// Settings, voice, confirm, answer.

function settingsScreen(state: State): Hud {
  const { ui } = state;
  const page = new Page(ui.icons);
  page.add({ name: "header", content: "Settings", brightness: 3, x: 16, y: 4, width: 552, height: 30 });
  const gutter: Cell[] = [];
  SETTINGS.forEach((id, index) => {
    const selected = index === ui.cursor;
    const current = (id === "floor" && state.floor.mode === "floor") || (id === "counter" && state.floor.mode === "counter");
    if (selected) gutter.push({ kind: "rect", x: 0, y: index * 28 + 2, w: 4, h: 24, tone: "hot", fill: true });
    gutter.push({ kind: "icon", icon: SETTING_ICON[id], x: 10, y: index * 28 + 3, size: 21, tone: selected ? "hot" : "cool" });
    page.add({ name: `row${index + 1}`, content: `${!ui.icons && selected ? "> " : ""}${settingLabel(id, state)}${current ? " (now)" : ""}`, brightness: selected ? 4 : 2, x: ui.icons ? 60 : 16, y: 38 + index * 28, width: 500, height: 28 });
  });
  page.image("ico-rows", 16, 38, 40, 140, gutter);
  strip(page, state, [{ gesture: "tap", does: "check" }, { gesture: "double", does: "back" }]);
  footer(page, state, "Tap: choose · 2x tap: back", ui.icons ? 218 : 16, ui.icons ? 350 : 552);
  return page.done();
}

const SAY_FLOOR = ["\"Table 4 wants the check\"", "\"Seat 2 no shellfish\"", "\"Does the chowder have dairy?\""];
const SAY_COUNTER = ["\"Seat 3 no shellfish, severe\"", "\"86 uni\"", "\"Next course\""];

function voiceScreen(state: State): Hud {
  const { ui, floor } = state;
  const page = new Page(ui.icons);
  const listening = ui.voice?.phase === "listening";
  page.add({ name: "header", content: listening ? "Listening..." : "Got it, one moment...", brightness: 4, x: 16, y: 4, width: 552, height: 30 });
  page.image("ico-big", 8, 44, 144, 144, [
    { kind: "icon", icon: "mic", x: 16, y: 8, size: 112, tone: "hot", ...(listening ? { invert: true } : {}) },
  ]);
  const examples = floor.mode === "counter" ? SAY_COUNTER : SAY_FLOOR;
  page.add({ name: "row1", content: "Say it like:", brightness: 2, x: ui.icons ? 172 : 16, y: 52, width: 396, height: 30 });
  examples.forEach((line, index) => {
    page.add({ name: `row${index + 2}`, content: line, brightness: 3, x: ui.icons ? 172 : 16, y: 86 + index * 34, width: 396, height: 30 });
  });
  footer(page, state, listening ? "Release (or tap) to send · 2x tap: cancel" : "Transcribing...", 16, 552);
  return page.done();
}

function actionCells(action: Action, floor: Floor): Cell[] {
  const cells: Cell[] = [];
  let x = 4;
  const tile = (text: string) => {
    cells.push({ kind: "rect", x, y: 26, w: 52, h: 48, tone: "warm", line: 2, r: 8 });
    cells.push({ kind: "label", text, x: x + 26, y: 58, size: 20, tone: "hot", align: "center", bold: true });
    x += 60;
  };
  const icon = (id: IconId, invert = false) => {
    cells.push({ kind: "icon", icon: id, x, y: 22, size: 56, tone: "hot", ...(invert ? { invert } : {}) });
    x += 64;
  };
  const table = "table" in action ? tableById(floor, action.table) : undefined;
  if (table && floor.mode === "floor") tile(`T${table.label}`);
  if ("seat" in action && typeof action.seat === "number") tile(`S${action.seat}`);
  switch (action.type) {
    case "restrict": icon(ALLERGEN_ICON[action.allergen], action.severity === "severe"); break;
    case "request": icon(REQUEST_ICON[action.kind]); break;
    case "order": icon("ordered"); break;
    case "seat": icon("guests"); break;
    case "fire": icon("fire"); break;
    case "serve": icon("cloche"); break;
    case "check": icon("bill"); break;
    case "paid": icon("paid"); break;
    case "clear": icon("dirty"); break;
    case "tag": icon(TAG_ICON[action.tag]); break;
    case "note": icon("note"); break;
    case "out": icon("out"); break;
    case "next-course": icon("next"); break;
    case "seat-done": icon("check"); break;
    case "swap": icon("swap"); break;
    default: icon("check");
  }
  return cells;
}

function confirmScreen(state: State, now: number): Hud {
  const { ui, floor } = state;
  const pending = ui.pending;
  if (!pending) return homeFor(state);
  const page = new Page(ui.icons);
  page.add({ name: "header", content: one(`${pending.reason ?? "Heard"}: "${pending.heard}"`, 540), brightness: pending.reason && !pending.auto ? 3 : 2, x: 16, y: 4, width: 552, height: 30 });
  page.image("ico-card", 8, 40, 260, 100, actionCells(pending.intent.action, floor));
  page.add({ name: "row1", content: wrapText(pending.intent.confirm, ui.icons ? 290 : 540, 3), brightness: 4, x: ui.icons ? 276 : 16, y: 44, width: ui.icons ? 292 : 552, height: 92 });
  const left = Math.max(0, Math.ceil((pending.until - now) / 1000));
  page.add({ name: "row2", content: pending.auto ? `Saving in ${left}s` : `Save it? Say "yes" (${left}s)`, brightness: pending.auto ? 3 : 4, x: 16, y: 150, width: 552, height: 30 });
  const kitchen = ["order", "restrict", "swap", "out", "note", "fire", "next-course"].includes(pending.intent.action.type);
  page.add({ name: "row3", content: kitchen ? "The kitchen gets it on Telegram." : pending.intent.via === "note" ? "Saved as a note on this table." : " ", brightness: 2, x: 16, y: 184, width: 552, height: 30 });
  strip(page, state, [{ gesture: "tap", does: "check" }, { gesture: "double", does: "undo" }]);
  footer(page, state, hint(state, pending.auto ? "Tap: save now · 2x tap: cancel" : "Tap: save · 2x tap: no", pending.auto ? `Say "cancel" to stop` : `Say "yes" or "no"`), ui.icons ? 218 : 16, ui.icons ? 350 : 552);
  return page.done();
}

function answerScreen(state: State): Hud {
  const { ui, floor } = state;
  const answer = ui.answer;
  if (!answer) return homeFor(state);
  const dish = dishById(floor, answer.dish);
  const page = new Page(ui.icons);
  page.add({ name: "header", content: one(dish?.name ?? answer.dish, 540), brightness: 4, x: 16, y: 4, width: 552, height: 30 });
  // All ten allergens, the ones in the dish lit and filled: a server can read it across the room.
  const grid: Cell[] = [];
  ALLERGENS.forEach((allergen, index) => {
    const col = index % 5;
    const row = Math.floor(index / 5);
    const x = 4 + col * 56;
    const y = 4 + row * 70;
    const has = dish?.allergens.includes(allergen) ?? false;
    const asked = answer.allergen === allergen;
    if (asked) grid.push({ kind: "rect", x: x - 2, y: y - 2, w: 52, h: 66, tone: "hot", line: 2, r: 6 });
    grid.push({ kind: "icon", icon: ALLERGEN_ICON[allergen], x: x + 6, y: y + 4, size: 36, tone: has ? "hot" : "dim", ...(has ? { invert: true } : {}) });
    grid.push({ kind: "label", text: ALLERGEN_SHORT[allergen], x: x + 24, y: y + 60, size: 12, tone: has ? "hot" : "dim", align: "center", bold: has });
  });
  page.image("ico-grid", 8, 40, 284, 144, grid);
  const swap = answer.allergen && answer.verdict === "yes" ? dishById(floor, dish?.subs?.[answer.allergen]) : undefined;
  const x = ui.icons ? 304 : 16;
  const width = ui.icons ? 264 : 552;
  page.add({ name: "row1", content: answer.verdict === "list" ? "Contains:" : answer.verdict === "yes" ? `YES: ${ALLERGEN_NAME[answer.allergen!].toLowerCase()}` : `No ${ALLERGEN_NAME[answer.allergen!].toLowerCase()}`, brightness: 4, x, y: 44, width, height: 32 });
  page.add({ name: "row2", content: wrapText(dish?.allergens.length ? dish.allergens.map((id) => ALLERGEN_NAME[id]).join(", ") : "None of the major allergens", width - 8, 3), brightness: 3, x, y: 80, width, height: 84 });
  page.add({ name: "row3", content: swap ? `Safe swap: ${swap.short}` : " ", brightness: 3, x, y: 168, width, height: 30 });
  page.add({ name: "row4", content: one(`Asked: "${answer.heard}"`, 540), brightness: 1, x: 16, y: 210, width: 552, height: 30 });
  strip(page, state, [{ gesture: "tap", does: "back" }, { gesture: "hold", does: "mic" }]);
  footer(page, state, hint(state, "Tap: back · Hold: ask again", `Say "back" · ask another`), ui.icons ? 218 : 16, ui.icons ? 350 : 552);
  return page.done();
}

function homeFor(state: State): Hud {
  return state.floor.mode === "counter" ? counterScreen(state) : nowScreen(state);
}

/** The whole screen for the current state. `now` only matters for countdowns. */
export function hudFor(state: State, now = state.floor.now): Hud {
  switch (state.ui.screen) {
    case "now": return nowScreen(state);
    case "table": return tableScreen(state);
    case "alert": return alertScreen(state);
    case "counter": return counterScreen(state);
    case "settings": return settingsScreen(state);
    case "voice": return voiceScreen(state);
    case "confirm": return confirmScreen(state, now);
    case "answer": return answerScreen(state);
  }
}

/** Names for the request kinds, for screen readers on the phone mirror. */
export const REQUEST_WORDS = REQUEST_NAME;
