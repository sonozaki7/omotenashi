// The same pure state machine drives the glasses and both simulators.
import {
  ALLERGEN_NAME, ALLERGENS, REQUEST_NAME, TAG_NAME,
  type Action, type Alert, type Dish, type Floor, type GuestTag,
  type Link, type Mode, type Note, type RequestKind, type Seat, type Table, type TeamMessage,
} from "../../../shared/contract";
import { coachSections } from "../../../shared/coach";
import { apply, channelById, clashes, dishById, primaryAction, refresh, safeSwap, tableById, unreadCount } from "../../../shared/engine";
import { ALLERGEN_ICON, REQUEST_ICON, TAG_ICON, isIconId, type IconId } from "../../../shared/icons";
import { routeUtterance, type VoiceAction } from "../../../shared/intents";
import type { Input } from "./events";
import { messagePages } from "./textfit";

export type Screen =
  | "now" | "counter" | "table" | "alert" | "settings" | "voice" | "confirm"
  | "course" | "course-actions" | "guest" | "guest-actions" | "allergens" | "severity" | "tags"
  | "menu" | "dish" | "dish-actions" | "order-seats" | "guests" | "requests" | "party-size"
  | "messages" | "replies" | "message-body" | "channels" | "notes" | "note" | "coach" | "coach-card" | "guest-facts";

interface Frame {
  screen: Screen;
  cursor: number;
  table?: string;
  /** Dish/message/note/channel/allergen id, depending on the screen. */
  subject?: string;
  seat?: number;
  index?: number;
  section?: number;
}

export interface Pending {
  action: VoiceAction;
  until: number;
}

interface Queued {
  action: VoiceAction;
  until: number;
}

type Undo =
  | { kind: "queued"; item: Queued; until: number }
  | { kind: "practice"; action: VoiceAction; id: string; until: number };

export interface Ui extends Frame {
  trail: Frame[];
  shown: string[];
  voice?: { phase: "listening" | "thinking"; startedAt: number; channel?: string };
  pending?: Pending;
  flash?: { text: string; until: number };
  undo?: Undo;
  queue: Queued[];
  icons: boolean;
  link: Link;
  handsFree: boolean;
  coach: boolean;
}

export interface State {
  floor: Floor;
  ui: Ui;
}

export type Command =
  | { kind: "act"; action: Action; floor: Floor }
  | { kind: "mic"; on: boolean; cancel?: boolean }
  | { kind: "exit" }
  | { kind: "mode"; mode: Mode }
  | { kind: "restart" }
  | { kind: "icons" | "listen" | "coach"; on: boolean }
  | { kind: "practice-undo"; floor: Floor }
  | { kind: "handover" };

export interface Step {
  state: State;
  commands: Command[];
}

export const ROWS_VISIBLE = 4;
export const CONFIRM_MS = 3_000;
export const FLASH_MS = 4_000;
export const UNDO_MS = 6_000;

export function initialUi(mode: Mode, link: Link, icons = true, handsFree = true, coach = link !== "live"): Ui {
  return { screen: mode === "counter" ? "counter" : "now", cursor: 0, trail: [], shown: [], queue: [], icons, link, handsFree, coach };
}

function flash(ui: Ui, text: string, now: number): Ui {
  return { ...ui, flash: { text, until: now + FLASH_MS } };
}

type Open = Omit<Frame, "cursor">;

function frame(ui: Ui): Frame {
  const { screen, cursor, table, subject, seat, index, section } = ui;
  return { screen, cursor, table, subject, seat, index, section };
}

function open(state: State, data: Open): State {
  return {
    ...state,
    ui: {
      ...state.ui, table: undefined, subject: undefined, index: undefined, seat: undefined, section: undefined,
      ...data, cursor: 0, trail: [...state.ui.trail, frame(state.ui)],
    },
  };
}

function back(state: State): State {
  const { trail } = state.ui;
  const previous = trail.at(-1);
  if (!previous) return state;
  return {
    ...state,
    ui: { ...state.ui, ...previous, cursor: previous.cursor, trail: trail.slice(0, -1), pending: undefined, voice: undefined },
  };
}

export function windowStart(cursor: number, length: number, visible = ROWS_VISIBLE): number {
  return Math.max(0, Math.min(cursor - 1, length - visible));
}

export function channelIcon(floor: Floor, id: string): IconId {
  const icon = channelById(floor, id)?.icon;
  return icon && isIconId(icon) ? icon : "chat";
}

const STATUS_ICON = { pending: "clock", sent: "check", seen: "checks", failed: "failed" } as const;
const STATUS_LABEL = { pending: "Pending", sent: "Sent", seen: "Seen", failed: "Failed" } as const;

export function statusIcon(message: TeamMessage): IconId {
  if (message.resolved) return "check";
  return message.dir === "out" ? STATUS_ICON[message.status ?? "pending"] : message.read ? "chat" : "inbox";
}

export function messageStatus(message: TeamMessage): string {
  if (message.resolved) return "Done by staff";
  return message.dir === "out" ? STATUS_LABEL[message.status ?? "pending"] : message.read ? "Read" : "New";
}

export interface Entry {
  label: string;
  icon: IconId;
  open?: Open;
  action?: Action;
  detail?: string;
  alert?: Alert;
  key?: string;
  unread?: boolean;
  command?: Command;
  reply?: string;
}

export interface Row extends Entry {
  kind: "alert" | "table" | "section";
  table?: string;
}

function sections(floor: Floor, ui: Ui): Entry[] {
  const unread = unreadCount(floor);
  return [
    { label: `Messages${unread ? ` (${unread} new)` : ""}`, icon: "inbox", open: { screen: "messages" }, unread: unread > 0 },
    { label: "Notes", icon: "note", open: { screen: "notes" } },
    { label: "Menu", icon: "menu", open: { screen: "menu" } },
    ...(ui.coach ? [{ label: "Coach", icon: "coach", open: { screen: "coach" } } as const] : []),
    { label: "Settings", icon: "gear", open: { screen: "settings" } },
  ];
}

export function homeRows(state: State): Row[] {
  const { floor, ui } = state;
  return [
    ...floor.alerts.map((alert): Row => ({ kind: "alert", alert, label: alert.text, icon: "alert", action: primaryAction(alert, floor) })),
    ...[...floor.tables].sort((a, b) => a.label.localeCompare(b.label, "en", { numeric: true })).map((table): Row =>
      ({ kind: "table", table: table.id, label: `Table ${table.label}`, icon: "table", open: { screen: "table", table: table.id } })),
    ...sections(floor, ui).map((entry): Row => ({ ...entry, kind: "section" })),
  ];
}

export function counterRows(state: State): Entry[] {
  const { floor, ui } = state;
  const table = floor.tables[0];
  const nowDish = dishById(floor, floor.courses[floor.course]?.dish);
  const nextDish = dishById(floor, floor.courses[floor.course + 1]?.dish);
  const rows: Entry[] = [
    { label: `Now: ${nowDish?.short ?? "No course"}`, icon: "nigiri", open: nowDish ? { screen: "course", index: floor.course } : undefined },
  ];
  if (nextDish) {
    const adjustments = courseSeats(floor, floor.course + 1);
    rows.push({
      label: `Next: ${nextDish.short}`, icon: adjustments.length ? "swap" : "next",
      detail: adjustments.map((item) => `S${item.seat} ${item.hold ? "HOLD" : item.swap?.short ?? ""}`).join(", "),
      open: { screen: "course", index: floor.course + 1 },
    });
  }
  for (const seat of table?.seats ?? []) rows.push(guestEntry(table!, seat));
  rows.push(...sections(floor, ui));
  return rows;
}

function restrictionLabel(seat: Seat): string {
  return [...seat.restrictions].sort((a, b) => Number(b.severity === "severe") - Number(a.severity === "severe"))
    .map((r) => `${ALLERGEN_NAME[r.allergen]} (${r.severity === "pref" ? "prefers no" : r.severity})`).join(", ");
}

export function guestRecordText(state: State): string {
  const table = tableById(state.floor, state.ui.table);
  const seat = table?.seats.find((item) => item.n === state.ui.seat);
  if (!seat) return "No guest assigned to this seat.";
  const captured = state.floor.notes.filter((note) => note.table === table!.id && note.seat === seat.n);
  const records = seat.notes.filter((note) => !captured.some((item) => item.text === note));
  return [...records, ...(seat.prefs?.length ? [`Prior venue record: ${seat.prefs.join(", ")}. Confirm it still applies.`] : []),
    ...captured.map((note) => `Staff note this shift: ${note.text}`),
    ...(!records.length && !captured.length && !seat.prefs?.length ? ["Not recorded: preferences, history and source. Ask the guest; do not assume."] : []),
    "A note is a record of what was said, not kitchen clearance."].join("\n\n");
}

function guestEntry(table: Table, seat: Seat): Entry {
  return {
    label: `S${seat.n}${seat.name ? ` ${seat.name}` : ""}${seat.done ? " - clear" : ""}`,
    icon: "guest", detail: restrictionLabel(seat) || seat.prefs?.join(", ") || seat.notes[0],
    open: { screen: "guest", table: table.id, seat: seat.n },
  };
}

export interface CourseSeat { seat: number; swap?: Dish; hold?: string; suggestion?: Dish; }

export function courseSeats(floor: Floor, index: number): CourseSeat[] {
  const course = floor.courses[index];
  if (!course) return [];
  return (floor.tables[0]?.seats ?? []).flatMap((seat): CourseSeat[] => {
    const swap = dishById(floor, seat.swaps[course.id]);
    const dish = swap ?? dishById(floor, course.dish);
    const hits = clashes(dish, seat);
    if (!dish || dish.out) return [{ seat: seat.n, swap, hold: dish?.out ? "out" : "check dish" }];
    if (hits.length) {
      return [{
        seat: seat.n, hold: hits.map((hit) => `${ALLERGEN_NAME[hit.allergen]}${hit.severity === "severe" ? " (severe)" : ""}`).join(", "),
        suggestion: safeSwap(floor, dish, seat), swap,
      }];
    }
    return swap ? [{ seat: seat.n, swap }] : [];
  });
}

function servingHold(floor: Floor, table: Table): boolean {
  return table.orders.some((line) => line.status === "up" && table.seats.some((seat) =>
    (!line.seat || line.seat === seat.n) && clashes(dishById(floor, line.dish), seat).length > 0));
}

function tableEntries(floor: Floor, table: Table): Entry[] {
  const id = table.id;
  const rows: Entry[] = [];
  for (const alert of floor.alerts.filter((item) => item.table === id && item.kind === "allergy")) {
    rows.push({ action: primaryAction(alert, floor), label: `Hold S${alert.seat}: check with kitchen`, icon: "alert", alert });
  }
  const up = table.orders.filter((line) => line.status === "up");
  if (up.length && !servingHold(floor, table)) rows.push({ action: { type: "serve", table: id }, label: `Mark served (${up.length})`, icon: "cloche" });
  for (const request of table.requests) {
    rows.push({ action: request.kind === "check" ? { type: "check", table: id } : { type: "done-request", table: id, kind: request.kind }, label: request.kind === "check" ? "Drop check" : `Done: ${REQUEST_NAME[request.kind]}`, icon: REQUEST_ICON[request.kind] });
  }
  const sent = table.orders.filter((line) => line.status === "draft" || line.status === "sent").length;
  if (sent) rows.push({ action: { type: "fire", table: id }, label: `Send reviewed order (${sent})`, detail: "Check guest, dish and dietary requests first.", icon: "fire" });
  if (table.state === "open") {
    rows.push({ label: "Seat party", icon: "guests", open: { screen: "party-size", table: id } });
  } else if (table.state === "check") {
    rows.push({ label: "Mark paid", icon: "paid", action: { type: "paid", table: id } });
  } else if (table.state === "paid" || table.state === "dirty") {
    rows.push({ label: "Reset table", icon: "dirty", action: { type: "clear", table: id } });
  } else {
    rows.push({ label: "Mark visited", icon: "check", action: { type: "done-request", table: id } });
    if (table.state === "eating" && !table.requests.some((item) => item.kind === "check")) {
      rows.push({ label: "Drop check", icon: "bill", action: { type: "check", table: id } });
    }
  }
  for (const [index, order] of table.orders.entries()) {
    const dish = dishById(floor, order.dish);
    if (!dish) continue;
    rows.push({
      label: `${order.seat ? `S${order.seat} ` : ""}${dish.short} - ${order.status}`, icon: "menu",
      open: { screen: "dish", table: id, subject: dish.id, index, seat: order.seat },
    });
  }
  if (table.seats.length) rows.push(
    { label: "Guests", icon: "guests", open: { screen: "guests", table: id } },
    { label: "Add order", icon: "ordered", open: { screen: "menu", table: id } },
    { label: "Add request", icon: "hand", open: { screen: "requests", table: id } },
  );
  return rows;
}

export function noteWhere(note: Pick<Note, "table" | "seat">, floor: Floor): string {
  const label = note.table ? tableById(floor, note.table)?.label ?? note.table : undefined;
  const seat = note.seat !== undefined ? `Seat ${note.seat}` : "";
  if (floor.mode === "counter" && note.table) return seat || "Counter";
  return label ? `Table ${label}${seat ? ` / ${seat}` : ""}` : "Shift";
}

export function orderedMessages(floor: Floor): TeamMessage[] {
  return [...floor.messages].sort((a, b) => b.at - a.at);
}

export function orderedNotes(state: State): Note[] {
  const { ui, floor } = state;
  return floor.notes.filter((note) => (!ui.table || ui.table === note.table) && (!ui.seat || ui.seat === note.seat))
    .sort((a, b) => b.at - a.at);
}

export function entries(state: State): Entry[] {
  const { floor, ui } = state;
  const table = tableById(floor, ui.table);
  const seat = table?.seats.find((item) => item.n === ui.seat);
  const dish = dishById(floor, ui.subject);
  switch (ui.screen) {
    case "now": return homeRows(state);
    case "counter": return counterRows(state);
    case "table": return table ? tableEntries(floor, table) : [];
    case "guests": return table?.seats.map((guest) => guestEntry(table, guest)) ?? [];
    case "party-size": return table ? Array.from({ length: table.capacity }, (_, i): Entry => ({
      label: `Seat ${i + 1}`, icon: "guests", action: { type: "seat", table: table.id, guests: i + 1 },
    })) : [];
    case "requests": return table ? (Object.keys(REQUEST_NAME) as RequestKind[]).map((kind): Entry => ({
      label: REQUEST_NAME[kind], icon: REQUEST_ICON[kind], action: { type: "request", table: table.id, kind },
    })) : [];
    case "menu": return [
      ...(floor.mode === "counter" && floor.courses.length ? [{ label: "Course sequence", icon: "nigiri", open: { screen: "course", index: 0 } } as const] : []),
      ...floor.menu.map((item): Entry => ({
        label: `${item.short}${item.out ? " - out" : ""}`, icon: item.out ? "out" : "menu", open: { screen: "dish", table: ui.table, subject: item.id },
      })),
    ];
    case "dish-actions": return dish ? [
      ...(table && ui.index !== undefined && table.orders[ui.index]?.status === "draft" ? [{ label: "Remove unsent draft", icon: "back", action: { type: "remove-draft", table: table.id, line: table.orders[ui.index]!.id } } as const] : []),
      ...(table && !dish.out ? [{ label: "Add to order", icon: "ordered", open: { screen: "order-seats", table: table.id, subject: dish.id } } as const] : []),
      ...(!dish.out ? [{ label: "Mark out for tonight", icon: "out", action: { type: "out", dish: dish.id } } as const] : []),
    ] : [];
    case "order-seats": return table && dish && !dish.out ? table.seats.map((item): Entry => ({
      label: `Seat ${item.n}${item.name ? ` - ${item.name}` : ""}`, icon: "seat",
      action: { type: "order", table: table.id, dish: dish.id, seat: item.n },
    })) : [];
    case "course-actions": {
      const i = ui.index ?? floor.course;
      const course = floor.courses[i];
      const counter = floor.tables[0];
      const current = dishById(floor, course?.dish);
      const adjustments = courseSeats(floor, i);
      const actions: Entry[] = adjustments.map((item) => {
        const from = item.swap ?? current;
        return {
          label: item.hold
            ? `S${item.seat} HOLD: ${item.hold}`
            : `S${item.seat} swap: ${item.swap?.short}`,
          icon: item.hold ? "alert" : "swap",
          detail: item.suggestion ? `After kitchen check: record ${item.suggestion.short}` : item.hold ? "Check with the kitchen before plating." : undefined,
          ...(item.suggestion && counter && from && i > floor.course ? {
            action: { type: "swap", table: counter.id, seat: item.seat, from: from.id, to: item.suggestion.id },
          } : {}),
        };
      });
      if (i === floor.course + 1 && current && !current.out && !adjustments.some((item) => item.hold)) {
        actions.unshift({ label: `Plate ${current.short}`, icon: "cloche", action: { type: "next-course" } });
      }
      if (current && !current.out && i >= floor.course) actions.push({ label: `Mark ${current.short} out`, action: { type: "out", dish: current.id }, icon: "out" });
      return actions;
    }
    case "guest-actions": {
      if (!table || !seat) return [];
      const scope = { table: table.id, seat: seat.n };
      return [
        ...(floor.mode === "counter" ? [{ label: seat.done ? "Mark eating" : "Mark clear", action: { type: "seat-done", seat: seat.n }, icon: "check" } as const] : []),
        { label: "Guest notes", open: { screen: "notes", ...scope }, icon: "note" },
        { label: "Where this info came from", open: { screen: "guest-facts", ...scope }, icon: "note" },
        { label: "Add restriction", open: { screen: "allergens", ...scope }, icon: "alert" },
        { label: "Add guest tag", open: { screen: "tags", ...scope }, icon: "vip" },
      ];
    }
    case "allergens": return ALLERGENS.map((allergen): Entry => ({
      label: ALLERGEN_NAME[allergen], icon: ALLERGEN_ICON[allergen], open: { screen: "severity", table: ui.table, seat: ui.seat, subject: allergen },
    }));
    case "severity": {
      const allergen = ALLERGENS.find((id) => id === ui.subject);
      return table && seat && allergen ? (["severe", "avoid", "pref"] as const).map((severity): Entry => ({
        label: { severe: "Severe allergy", avoid: "Avoid", pref: "Preference" }[severity], icon: ALLERGEN_ICON[allergen],
        action: { type: "restrict", table: table.id, seat: seat.n, allergen, severity },
      })) : [];
    }
    case "tags": return table && seat ? (Object.keys(TAG_NAME) as GuestTag[]).map((tag): Entry => ({
      label: TAG_NAME[tag], icon: TAG_ICON[tag], action: { type: "tag", table: table.id, seat: seat.n, tag },
    })) : [];
    case "messages": return [
      { label: "New message", icon: "mic", open: { screen: "channels" }, key: "new" },
      ...orderedMessages(floor).map((message): Entry => ({
        label: `${channelById(floor, message.channel)?.name ?? message.channel} - ${message.text}`,
        icon: channelIcon(floor, message.channel), unread: message.dir === "in" && !message.read,
        open: { screen: "replies", subject: message.id }, key: message.id,
      })),
    ];
    case "channels": return floor.channels.map((channel): Entry => ({
      label: channel.name, icon: channelIcon(floor, channel.id),
      open: { screen: "voice", subject: channel.id },
    }));
    case "replies": {
      const message = floor.messages.find((item) => item.id === ui.subject);
      if (!message) return [];
      const body: Entry = { label: "Read full message", icon: "ordered", open: { screen: "message-body", subject: message.id, index: 0 } };
      const showBody = message.text.length > 150 || message.text.includes("\n");
      if (message.dir === "out") return [
        ...(showBody ? [body] : []),
        ...(!message.resolved ? [{ label: "Mark request complete", icon: "check", action: { type: "resolve-message", id: message.id } } as const] : []),
      ];
      const channel = channelById(floor, message.channel);
      return [
        ...(showBody ? [body] : []),
        ...(channel?.quick ?? []).map((reply): Entry => ({ label: reply, icon: "chat", reply })),
        { label: "Speak reply", icon: "mic", open: { screen: "voice", subject: message.channel } },
        ...(!message.read ? [{ label: "Mark read", icon: "check", action: { type: "read", id: message.id } } as const] : []),
      ];
    }
    case "notes": return [
      ...(!ui.seat && channelById(floor, "manager") ? [{ label: `Send handover to ${channelById(floor, "manager")?.name ?? "Manager"}`, icon: "manager", command: { kind: "handover" }, key: "handover" } as const] : []),
      ...orderedNotes(state).map((note): Entry => ({
        label: `${noteWhere(note, floor)} - ${note.text}`, icon: "note",
        open: { screen: "note", table: note.table, seat: note.seat, subject: note.id }, key: note.id,
      })),
    ];
    case "coach": return coachSections(floor.mode).map((item, section): Entry => ({
      label: item.title, icon: "coach", open: { screen: "coach-card", section, index: 0 },
    }));
    case "settings": return [
      { label: floor.mode === "counter" ? "Switch to diner floor" : "Switch to omakase counter", icon: floor.mode === "counter" ? "table" : "nigiri",
        command: { kind: "mode", mode: floor.mode === "counter" ? "floor" : "counter" } },
      { label: `Coach: ${ui.coach ? "on" : "off"}`, icon: "coach", command: { kind: "coach", on: !ui.coach } },
      { label: `Hands-free mic: ${ui.handsFree ? "on" : "off"}`, icon: "mic", command: { kind: "listen", on: !ui.handsFree } },
      { label: ui.icons ? "Switch to words only" : "Turn on icons", icon: "words", command: { kind: "icons", on: !ui.icons } },
      ...(ui.link !== "live" ? [{ label: "Restart Practice", icon: "undo", command: { kind: "restart" } } as const] : []),
    ];
    default: return [];
  }
}

export function currentAlert(state: State): Alert | undefined {
  return state.floor.alerts.find((item) => item.id === state.ui.subject);
}

export function maybeInterrupt(state: State): State {
  if (state.ui.screen === "voice" || state.ui.screen === "confirm" || state.ui.screen === "alert") return state;
  const alert = state.floor.alerts.find((item) => item.priority === 4 && !state.ui.shown.includes(item.id));
  if (!alert) return state;
  const next = open(state, { screen: "alert", subject: alert.id });
  return { ...next, ui: { ...next.ui, shown: [...next.ui.shown, alert.id] } };
}

const clamp = (at: number, length: number) => Math.min(Math.max(length - 1, 0), Math.max(at, 0));

export function floorChanged(state: State, floor: Floor): State {
  const key = (state.ui.screen === "messages" || state.ui.screen === "notes") ? entries(state)[state.ui.cursor]?.key : undefined;
  let next = { ...state, floor };
  if (next.ui.screen === "alert" && !currentAlert(next)) next = back(next);
  const rows = entries(next);
  const found = key ? rows.findIndex((row) => row.key === key) : -1;
  const browsable = ["course", "guest", "dish", "coach-card"].includes(next.ui.screen);
  return maybeInterrupt({ ...next, ui: { ...next.ui, cursor: browsable ? next.ui.cursor : found >= 0 ? found : clamp(next.ui.cursor, rows.length) } });
}

function act(state: State, action: Action, now: number): Step {
  const result = apply(state.floor, action, now);
  return {
    state: { ...state, floor: result.floor, ui: result.said ? flash(state.ui, result.said, now) : state.ui },
    commands: [{ kind: "act", action, floor: result.floor }],
  };
}

export function tickUi(state: State, now: number): Step {
  let next = state;
  const commands: Command[] = [];
  if (state.ui.undo && now >= state.ui.undo.until) next = { ...next, ui: { ...next.ui, undo: undefined } };
  if (state.ui.flash && now >= state.ui.flash.until) next = { ...next, ui: { ...next.ui, flash: undefined } };
  const due = next.ui.queue.filter((record) => now >= record.until);
  if (due.length) {
    next = { ...next, ui: { ...next.ui, queue: next.ui.queue.filter((record) => now < record.until) } };
    for (const item of due) {
      const result = act(next, item.action, now);
      next = result.state;
      commands.push(...result.commands);
    }
  }
  if (next.ui.screen === "confirm" && next.ui.pending && now >= next.ui.pending.until) {
    const result = commitPending(next, now);
    return { state: result.state, commands: [...commands, ...result.commands] };
  }
  return { state: next, commands };
}

function commitPending(state: State, now: number): Step {
  const action = state.ui.pending?.action;
  if (!action) return { state, commands: [] };
  const previous = back(state);
  const until = now + UNDO_MS;
  if (state.ui.link === "live" || state.ui.link === "cloud") {
    // Telegram posts can't reliably be recalled. Hold the post locally until Undo expires.
    const item = { action, until };
    const ui = flash({ ...previous.ui, queue: [...previous.ui.queue, item], undo: { kind: "queued", item, until } }, action.type === "message" ? "Queued to send" : "Queued to save", now);
    return { state: maybeInterrupt({ ...previous, ui }), commands: [] };
  }
  const result = act(previous, action, now);
  const id = action.type === "message" ? result.state.floor.messages[0]?.id : result.state.floor.notes[0]?.id;
  if (id && result.state.floor.seq !== previous.floor.seq) {
    result.state = { ...result.state, ui: { ...result.state.ui, undo: { kind: "practice", action, id, until } } };
  }
  return { ...result, state: maybeInterrupt(result.state) };
}

function undo(state: State, now: number): Step {
  const mark = state.ui.undo;
  if (!mark || now >= mark.until) return { state, commands: [] };
  const ui = flash({ ...state.ui, undo: undefined }, "Undone", now);
  if (mark.kind === "queued") {
    return { state: { ...state, ui: { ...ui, queue: ui.queue.filter((item) => item !== mark.item) } }, commands: [] };
  }
  let floor = state.floor;
  if (mark.action.type === "message") {
    floor = { ...floor, messages: floor.messages.filter((message) => message.id !== mark.id) };
  } else {
    const note = floor.notes.find((item) => item.id === mark.id);
    floor = { ...floor, notes: floor.notes.filter((item) => item.id !== mark.id) };
    if (note?.seat !== undefined) {
      floor.tables = floor.tables.map((table) => table.id === note.table ? {
        ...table, seats: table.seats.map((seat) => {
          if (seat.n !== note.seat) return seat;
          const at = seat.notes.lastIndexOf(note.text);
          return at < 0 ? seat : { ...seat, notes: seat.notes.filter((_, i) => i !== at) };
        }),
      } : table);
    }
  }
  floor = refresh(floor, now);
  return { state: floorChanged({ ...state, ui }, floor), commands: [{ kind: "practice-undo", floor }] };
}

export function voiceContext(state: State): { table?: string; seat?: number; channel?: string } {
  const { floor, ui } = state;
  // Voice and confirmation are overlays. Their parent still says where the wearer is.
  const location = [frame(ui), ...[...ui.trail].reverse()].find((item) => item.screen !== "voice" && item.screen !== "confirm");
  const channel = ui.screen === "voice" ? ui.voice?.channel : undefined;
  const context = channel ? { channel } : {};
  if (!location) return context;
  if (location.table) return { ...context, table: location.table, seat: location.seat };
  if (location.screen === "alert") {
    const alert = floor.alerts.find((item) => item.id === location.subject);
    return { ...context, table: alert?.table, seat: alert?.seat };
  }
  if (location.screen === "counter") {
    const row = counterRows(state)[location.cursor]?.open;
    if (row?.screen === "guest") return { ...context, table: row.table, seat: row.seat };
  }
  if (location.screen === "now") {
    const row = homeRows(state)[location.cursor];
    return { ...context, table: row?.table ?? row?.alert?.table, seat: row?.alert?.seat };
  }
  return context;
}

/** No transcript is put in UI state. Only a recognized note or message can open confirmation. */
export function ambient(state: State, text: string, now: number, context = voiceContext(state)): Step {
  const route = routeUtterance(text, state.floor, context);
  if (route.kind === "ignore") {
    return { state: state.ui.screen === "voice" ? floorChanged(back(state), state.floor) : state, commands: [] };
  }
  if (route.kind === "control") {
    const previous = state.ui.screen === "voice" ? back(state) : state;
    if (route.control === "undo") return undo(previous, now);
    if (previous.ui.screen === "confirm") {
      return route.control === "yes" ? commitPending(previous, now) : handle(previous, { kind: "double" }, now);
    }
    return { state: previous, commands: [] };
  }
  const previous = state.ui.screen === "voice" || state.ui.screen === "confirm" ? back(state) : state;
  const next = open(previous, { screen: "confirm" });
  return { state: { ...next, ui: { ...next.ui, pending: { action: route.action, until: now + CONFIRM_MS } } }, commands: [] };
}

function startVoice(state: State, now: number, channel?: string): Step {
  const next = open(state, { screen: "voice" });
  return {
    state: { ...next, ui: { ...next.ui, voice: { phase: "listening", startedAt: now, channel } } },
    commands: [{ kind: "mic", on: true }],
  };
}

const returnAfter = new Set<Screen>(["guest-actions", "requests", "party-size", "course-actions", "severity", "tags"]);

function activate(state: State, chosen: Entry, now: number): Step {
  const { floor, ui } = state;
  const none = { state, commands: [] };
  if (chosen.open) {
    if (chosen.open.screen === "voice") return startVoice(state, now, chosen.open.subject);
    return { state: open(state, chosen.open), commands: [] };
  }
  if (chosen.reply) {
    const message = floor.messages.find((item) => item.id === ui.subject && item.dir === "in");
    if (!message) return none;
    const sent = act(back(state), { type: "message", channel: message.channel, text: chosen.reply, table: message.table, seat: message.seat }, now);
    const read = act(sent.state, { type: "read", id: message.id }, now);
    return { state: read.state, commands: [...sent.commands, ...read.commands] };
  }
  if (chosen.action) {
    if (chosen.action.type === "serve") {
      const table = tableById(floor, chosen.action.table);
      if (table && servingHold(floor, table)) {
        return { state: { ...state, ui: flash(ui, "Allergy hold. Check with the kitchen.", now) }, commands: [] };
      }
    }
    let target = state;
    if (returnAfter.has(ui.screen)) target = back(state);
    if (ui.screen === "severity") target = back(back(target));
    if (ui.screen === "tags") target = back(target);
    if (ui.screen === "order-seats") target = back(back(back(state)));
    if (ui.screen === "dish-actions") target = chosen.action.type === "remove-draft" ? back(back(state)) : back(state);
    const result = act(target, chosen.action, now);
    return { ...result, state: floorChanged(result.state, result.state.floor) };
  }
  if (chosen.command) {
    const command = chosen.command;
    if (command.kind === "handover" && (ui.queue.length > 0 || ui.flash?.text === "Sending handover")) return none;
    if ((command.kind === "mode" || command.kind === "restart") && ui.queue.length) {
      return { state: { ...state, ui: flash(ui, "Wait for queued notes or messages", now) }, commands: [] };
    }
    const patch = command.kind === "coach" ? { coach: command.on } : command.kind === "icons" ? { icons: command.on } : command.kind === "listen" ? { handsFree: command.on } : {};
    return {
      state: { ...state, ui: command.kind === "handover" ? flash(ui, "Sending handover", now) : { ...ui, ...patch } },
      commands: [command],
    };
  }
  return none;
}

export function handle(state: State, input: Input, now: number): Step {
  const { ui, floor } = state;
  const none: Step = { state, commands: [] };
  if (input.kind === "surface") return input.enter ? { state: maybeInterrupt(state), commands: [] } : none;

  if (ui.screen === "voice") {
    if (input.kind === "double") return { state: floorChanged(back(state), floor), commands: [{ kind: "mic", on: false, cancel: true }] };
    if (ui.voice?.phase === "listening" && (input.kind === "tap" || (input.kind === "hold" && input.phase === "release"))) {
      return { state: { ...state, ui: { ...ui, voice: { ...ui.voice, phase: "thinking" } } }, commands: [{ kind: "mic", on: false }] };
    }
    return none;
  }

  if (ui.screen === "confirm") {
    if (input.kind === "tap") return commitPending(state, now);
    if (input.kind === "double") {
      const previous = back(state);
      return { state: maybeInterrupt({ ...previous, ui: flash(previous.ui, "Cancelled", now) }), commands: [] };
    }
    return none;
  }

  if (input.kind === "hold" && input.phase === "start") return startVoice(state, now);
  if (input.kind === "double") return ui.trail.length
    ? { state: floorChanged(back(state), floor), commands: [] }
    : ui.queue.length ? { state: { ...state, ui: flash(ui, "Wait for queued notes or messages.", now) }, commands: [] }
      : { state, commands: [{ kind: "exit" }] };

  if (ui.screen === "alert" && input.kind === "tap") {
    const alert = currentAlert(state);
    if (!alert) return { state: back(state), commands: [] };
    const step = act(back(state), primaryAction(alert, floor), now);
    return { ...step, state: floorChanged(step.state, step.state.floor) };
  }

  const delta = input.kind === "down" ? 1 : input.kind === "up" ? -1 : 0;
  if (ui.screen === "course") {
    if (delta) return { state: { ...state, ui: { ...ui, index: clamp((ui.index ?? floor.course) + delta, floor.courses.length) } }, commands: [] };
    if (input.kind === "tap") return { state: open(state, { screen: "course-actions", index: ui.index }), commands: [] };
  }
  if (ui.screen === "guest") {
    const seats = tableById(floor, ui.table)?.seats ?? [];
    if (delta) {
      const current = Math.max(0, seats.findIndex((seat) => seat.n === ui.seat));
      return { state: { ...state, ui: { ...ui, seat: seats[clamp(current + delta, seats.length)]?.n } }, commands: [] };
    }
    if (input.kind === "tap") return { state: open(state, { screen: "guest-actions", table: ui.table, seat: ui.seat }), commands: [] };
  }
  if (ui.screen === "dish") {
    const table = tableById(floor, ui.table);
    if (delta) {
      if (ui.index !== undefined && table?.orders.length) {
        const index = clamp(ui.index + delta, table.orders.length);
        const line = table.orders[index]!;
        return { state: { ...state, ui: { ...ui, index, subject: line.dish, seat: line.seat } }, commands: [] };
      }
      const index = Math.max(0, floor.menu.findIndex((dish) => dish.id === ui.subject));
      return { state: { ...state, ui: { ...ui, subject: floor.menu[clamp(index + delta, floor.menu.length)]?.id } }, commands: [] };
    }
    if (input.kind === "tap") return { state: open(state, { screen: "dish-actions", subject: ui.subject, table: ui.table, index: ui.index }), commands: [] };
  }
  if (ui.screen === "guest-facts" && delta) {
    return { state: { ...state, ui: { ...ui, index: clamp((ui.index ?? 0) + delta, messagePages(guestRecordText(state)).length) } }, commands: [] };
  }
  if (ui.screen === "message-body" && delta) {
    const message = floor.messages.find((item) => item.id === ui.subject);
    return { state: { ...state, ui: { ...ui, index: clamp((ui.index ?? 0) + delta, message ? messagePages(message.text).length : 0) } }, commands: [] };
  }

  if (ui.screen === "coach-card" && delta) {
    const cards = coachSections(floor.mode)[ui.section ?? 0]?.cards ?? [];
    return { state: { ...state, ui: { ...ui, index: clamp((ui.index ?? 0) + delta, cards.length) } }, commands: [] };
  }

  const rows = entries(state);
  if (delta && rows.length) return { state: { ...state, ui: { ...ui, cursor: clamp(ui.cursor + delta, rows.length) } }, commands: [] };
  const chosen = rows[ui.cursor];
  return input.kind === "tap" && chosen ? activate(state, chosen, now) : none;
}
