// The glasses' UI state machine. Pure: input in, new state and commands out. The same machine runs on
// the glasses, in the browser preview and in the website simulator, so a tap means the same thing
// everywhere.
//
// Gestures (R1 ring or the temple):
//   swipe  move the cursor
//   tap    do the one obvious thing for the row under the cursor
//   double back; on the home screen, exit
//   hold   talk: hold to speak, release to send (push-to-talk)
//
// Hands-free (the default): the mic stays open and the same moves are spoken. "yes" is a tap,
// "cancel"/"back" a double-tap, "undo" undoes; staff phrases act directly; a guest's "I'm allergic to
// shellfish" becomes a suggestion that waits for "yes". A chef with rice on their hands never needs the ring.

import type { Action, Alert, Floor, Link, Mode } from "../../../shared/contract";
import { apply, primaryAction, tableById } from "../../../shared/engine";
import type { Intent, MenuAnswer, Routed } from "../../../shared/intents";
import { answerMenuQuestion, parseIntent, routeUtterance } from "../../../shared/intents";
import type { Input } from "./events";

export type Screen = "now" | "table" | "alert" | "counter" | "settings" | "voice" | "confirm" | "answer";

/** One row of the home list: something that needs you, a table, or a setting. */
export type Row =
  | { kind: "alert"; alert: Alert }
  | { kind: "table"; table: string }
  | { kind: "setting"; id: SettingId };

export type SettingId = "floor" | "counter" | "listen" | "icons" | "restart";

export interface Pending {
  intent: Intent;
  heard: string;
  /** Auto-apply time; a tap applies now, a double-tap cancels. */
  until: number;
  /** false: a suggestion (something a guest said) that needs a "yes"; it expires instead of saving. */
  auto: boolean;
  /** Why it is on screen when it was not a command: "A guest said". */
  reason?: string;
}

export interface Ui {
  screen: Screen;
  /** Screen to go back to from voice/confirm/answer/alert/settings. */
  back: Screen;
  cursor: number;
  table?: string;
  /** Counter mode: 0..7 a seat, 8 = the next course, 9 = settings. */
  seatCursor: number;
  alertId?: string;
  /** Interrupts already shown once; they stay in the queue but do not take the screen again. */
  shown: string[];
  voice?: { phase: "listening" | "thinking"; startedAt: number };
  pending?: Pending;
  answer?: MenuAnswer & { heard: string };
  flash?: { text: string; until: number };
  /** One step of undo: the floor before the last change made from the glasses. */
  undo?: { floor: Floor; until: number; said: string };
  icons: boolean;
  link: Link;
  /** Mic always open, speech routed by `routeUtterance`. */
  handsFree: boolean;
  /** The last thing the room mic acted on, for the "ear" line. */
  lastHeard?: { text: string; at: number; used: boolean };
}

export interface State {
  floor: Floor;
  ui: Ui;
}

/** Things the shell must do outside the pure machine. */
export type Command =
  | { kind: "act"; action: Action; floor: Floor }
  | { kind: "mic"; on: boolean }
  | { kind: "exit" }
  | { kind: "mode"; mode: Mode }
  | { kind: "restart" }
  | { kind: "icons"; on: boolean }
  | { kind: "listen"; on: boolean };

export interface Step {
  state: State;
  commands: Command[];
}

export const ROWS_VISIBLE = 4;
export const CONFIRM_MS = 3_000;
/** A suggestion waits this long for a "yes", then goes away unsaved. */
export const SUGGEST_MS = 10_000;
export const FLASH_MS = 4_000;
export const UNDO_MS = 6_000;
export const COUNTER_SEATS = 8;
export const COUNTER_NEXT = 8;
export const COUNTER_SETTINGS = 9;

export function initialUi(mode: Mode, link: Link, icons = true, handsFree = true): Ui {
  return {
    handsFree,
    screen: mode === "counter" ? "counter" : "now",
    back: mode === "counter" ? "counter" : "now",
    cursor: 0,
    seatCursor: 0,
    shown: [],
    icons,
    link,
  };
}

export function homeOf(floor: Floor): Screen {
  return floor.mode === "counter" ? "counter" : "now";
}

export function homeRows(floor: Floor): Row[] {
  const rows: Row[] = floor.alerts.map((alert) => ({ kind: "alert", alert }));
  for (const table of [...floor.tables].sort((a, b) => Number(a.label) - Number(b.label) || a.label.localeCompare(b.label))) {
    rows.push({ kind: "table", table: table.id });
  }
  rows.push({ kind: "setting", id: "counter" }, { kind: "setting", id: "listen" }, { kind: "setting", id: "icons" }, { kind: "setting", id: "restart" });
  return rows;
}

export const SETTINGS: SettingId[] = ["floor", "counter", "listen", "icons", "restart"];

/** Actions offered on a table screen, in order: the most likely one first. */
export interface TableAction {
  action: Action;
  verb: string;
  icon: "cloche" | "fire" | "bill" | "paid" | "dirty" | "hand" | "water" | "cup" | "box" | "napkin" | "check" | "swap" | "guests" | "mic";
}

export function tableActions(floor: Floor, id: string): TableAction[] {
  const table = tableById(floor, id);
  if (!table) return [];
  const out: TableAction[] = [];
  for (const alert of floor.alerts.filter((item) => item.table === id && item.kind === "allergy" && item.swapTo)) {
    out.push({ action: primaryAction(alert, floor), verb: `Swap S${alert.seat}: ${alert.text.split(": ").pop()}`, icon: "swap" });
  }
  const up = table.orders.filter((line) => line.status === "up").length;
  if (up) out.push({ action: { type: "serve", table: id }, verb: `Served (${up} up)`, icon: "cloche" });
  for (const request of table.requests) {
    if (request.kind === "check") out.push({ action: { type: "check", table: id }, verb: "Drop check", icon: "bill" });
    else out.push({ action: { type: "done-request", table: id, kind: request.kind }, verb: `Done: ${request.kind}`, icon: request.kind === "water" ? "water" : request.kind === "refill" ? "cup" : request.kind === "boxes" ? "box" : request.kind === "napkins" ? "napkin" : "hand" });
  }
  const sent = table.orders.filter((line) => line.status === "sent").length;
  if (sent) out.push({ action: { type: "fire", table: id }, verb: `Fire (${sent} sent)`, icon: "fire" });
  switch (table.state) {
    case "open":
      out.push({ action: { type: "seat", table: id, guests: 2 }, verb: "Seat 2", icon: "guests" });
      out.push({ action: { type: "seat", table: id, guests: 4 }, verb: "Seat 4", icon: "guests" });
      break;
    case "eating":
      if (!table.requests.some((item) => item.kind === "check")) out.push({ action: { type: "check", table: id }, verb: "Drop check", icon: "bill" });
      out.push({ action: { type: "done-request", table: id }, verb: "Visited", icon: "check" });
      break;
    case "seated":
    case "ordered":
      out.push({ action: { type: "done-request", table: id }, verb: "Visited", icon: "check" });
      break;
    case "check":
      out.push({ action: { type: "paid", table: id }, verb: "Paid", icon: "paid" });
      break;
    case "paid":
    case "dirty":
      out.push({ action: { type: "clear", table: id }, verb: "Reset table", icon: "dirty" });
      break;
  }
  return out.slice(0, ROWS_VISIBLE);
}

function clampCursor(cursor: number, length: number): number {
  if (length <= 0) return 0;
  return Math.max(0, Math.min(length - 1, cursor));
}

/** Rows the cursor moves over on the current screen. */
export function rowCount(state: State): number {
  const { floor, ui } = state;
  switch (ui.screen) {
    case "now": return homeRows(floor).length;
    case "table": return tableActions(floor, ui.table ?? "").length;
    case "settings": return SETTINGS.length;
    default: return 0;
  }
}

/** The window of rows the list shows, keeping the cursor visible. */
export function windowStart(cursor: number, length: number, visible = ROWS_VISIBLE): number {
  if (length <= visible) return 0;
  return Math.max(0, Math.min(cursor - 1, length - visible));
}

function flash(ui: Ui, text: string, now: number): Ui {
  return { ...ui, flash: { text, until: now + FLASH_MS } };
}

/** Apply an action from the glasses: keep one undo step and tell the shell so the server hears it too. */
function act(state: State, action: Action, now: number): Step {
  const result = apply(state.floor, action, now);
  const ui: Ui = {
    ...flash(state.ui, result.said, now),
    undo: { floor: state.floor, until: now + UNDO_MS, said: result.said },
  };
  return { state: { floor: result.floor, ui }, commands: [{ kind: "act", action, floor: result.floor }] };
}

function goHome(state: State): State {
  const screen = homeOf(state.floor);
  const ui: Ui = { ...state.ui, screen, back: screen };
  delete ui.table;
  delete ui.alertId;
  delete ui.pending;
  delete ui.answer;
  delete ui.voice;
  return { ...state, ui };
}

/** The interrupt (a new severe allergy) takes the screen once, unless you are mid-sentence. */
export function maybeInterrupt(state: State): State {
  const { ui, floor } = state;
  if (ui.screen === "voice" || ui.screen === "confirm" || ui.screen === "alert") return state;
  const alert = floor.alerts.find((item) => item.priority === 4 && !ui.shown.includes(item.id));
  if (!alert) return state;
  return {
    ...state,
    ui: { ...ui, screen: "alert", back: ui.screen, alertId: alert.id, shown: [...ui.shown, alert.id] },
  };
}

/** The floor changed underneath us (the kitchen, another server, the sample script). */
export function floorChanged(state: State, floor: Floor): State {
  let next: State = { ...state, floor };
  const length = rowCount(next);
  next = { ...next, ui: { ...next.ui, cursor: clampCursor(next.ui.cursor, length) } };
  if (next.ui.screen === "alert" && !floor.alerts.some((item) => item.id === next.ui.alertId)) {
    next = { ...next, ui: { ...next.ui, screen: next.ui.back === "alert" ? homeOf(floor) : next.ui.back } };
  }
  return maybeInterrupt(next);
}

/** Time passed: expire the flash, the undo window, and apply a pending voice action whose countdown ran out. */
export function tickUi(state: State, now: number): Step {
  let ui = state.ui;
  if (ui.flash && now >= ui.flash.until) {
    ui = { ...ui };
    delete ui.flash;
  }
  if (ui.undo && now >= ui.undo.until) {
    ui = { ...ui };
    delete ui.undo;
  }
  let next: State = { ...state, ui };
  if (ui.screen === "confirm" && ui.pending && now >= ui.pending.until) {
    if (ui.pending.auto) return commitPending(next, now);
    const expired: Ui = flash({ ...ui, screen: ui.back }, "Not saved", now);
    delete expired.pending;
    return { state: { ...next, ui: expired }, commands: [] };
  }
  return { state: next, commands: [] };
}

function commitPending(state: State, now: number): Step {
  const pending = state.ui.pending;
  if (!pending) return { state, commands: [] };
  const back = state.ui.back === "confirm" || state.ui.back === "voice" ? homeOf(state.floor) : state.ui.back;
  const ui: Ui = { ...state.ui, screen: back };
  delete ui.pending;
  const step = act({ ...state, ui }, pending.intent.action, now);
  return { ...step, state: maybeInterrupt(step.state) };
}

/** What the voice heard, turned into a confirmation (or a menu answer). */
export function heard(state: State, text: string, now: number, intent?: Intent | null): State {
  const ui: Ui = { ...state.ui };
  delete ui.voice;
  const trimmed = text.trim();
  if (!trimmed) return { ...state, ui: flash({ ...ui, screen: ui.back }, "Didn't catch that", now) };
  const answer = answerMenuQuestion(trimmed, state.floor);
  if (answer) return { ...state, ui: { ...ui, screen: "answer", answer: { ...answer, heard: trimmed } } };
  const context = state.floor.mode === "counter"
    ? { table: state.floor.tables[0]?.id, ...(state.ui.seatCursor < COUNTER_SEATS ? { seat: state.ui.seatCursor + 1 } : {}) }
    : { ...(focusedTable(state) ? { table: focusedTable(state)! } : {}) };
  const parsed = intent ?? parseIntent(trimmed, state.floor, context);
  if (!parsed) return { ...state, ui: flash({ ...ui, screen: ui.back }, "Say a table: \"table 4 ...\"", now) };
  return { ...state, ui: { ...ui, screen: "confirm", pending: { intent: parsed, heard: trimmed, until: now + CONFIRM_MS, auto: true } } };
}

/** The voice context: the table or seat the person is on, so "no shellfish" lands in the right place. */
export function voiceContext(state: State): { table?: string; seat?: number } {
  if (state.floor.mode === "counter") {
    return { table: state.floor.tables[0]?.id, ...(state.ui.seatCursor < COUNTER_SEATS ? { seat: state.ui.seatCursor + 1 } : {}) };
  }
  const table = focusedTable(state);
  return table ? { table } : {};
}

/** The spoken equivalents of the ring. */
function control(state: State, word: string, now: number): Step {
  const { ui } = state;
  switch (word) {
    case "yes":
      return handle(state, { kind: "tap" }, now);
    case "no":
      if (ui.screen === "confirm" || ui.screen === "answer" || ui.screen === "alert" || ui.screen === "table" || ui.screen === "settings") return handle(state, { kind: "double" }, now);
      return { state, commands: [] };
    case "undo": {
      const undone = undo(state, now);
      return undone ?? { state: { ...state, ui: flash(ui, "Nothing to undo", now) }, commands: [] };
    }
    case "back":
      if (ui.screen === "now" || ui.screen === "counter") return { state, commands: [] }; // never exit by voice
      return handle(state, { kind: "double" }, now);
    case "next":
      return handle(state, { kind: "down" }, now);
    case "skip": {
      if (ui.screen === "alert") return handle(state, { kind: "double" }, now);
      if (ui.screen === "now") {
        const row = homeRows(state.floor)[ui.cursor];
        if (row?.kind === "alert") return act(state, { type: "ack", alert: row.alert.id }, now);
      }
      return handle(state, { kind: "down" }, now);
    }
  }
  return { state, commands: [] };
}

/**
 * One utterance from the open mic. `routed` may come from the server (which can ask Claude); otherwise
 * it is routed here with the deterministic rules.
 */
export function ambient(state: State, text: string, now: number, routed?: Routed): Step {
  const route = routed ?? routeUtterance(text, state.floor, voiceContext(state));
  const used = route.kind !== "ignore";
  const withEar = (next: State): State => ({ ...next, ui: { ...next.ui, lastHeard: { text: route.heard, at: now, used } } });
  // While a ring push-to-talk is open, the room mic stays out of the way.
  if (state.ui.screen === "voice") return { state, commands: [] };
  switch (route.kind) {
    case "ignore":
      return { state, commands: [] };
    case "control": {
      const step = control(state, route.control, now);
      return { ...step, state: withEar(step.state) };
    }
    case "question": {
      const back = state.ui.screen === "answer" || state.ui.screen === "confirm" ? state.ui.back : state.ui.screen;
      return { state: withEar({ ...state, ui: { ...state.ui, screen: "answer", back, answer: { ...route.answer, heard: route.heard } } }), commands: [] };
    }
    case "command":
    case "suggest": {
      const back = state.ui.screen === "confirm" || state.ui.screen === "answer" ? state.ui.back : state.ui.screen;
      const suggestion = route.kind === "suggest" && !route.auto;
      const pending: Pending = {
        intent: route.intent,
        heard: route.heard,
        until: now + (suggestion ? SUGGEST_MS : CONFIRM_MS),
        auto: !suggestion,
        ...(route.kind === "suggest" ? { reason: route.reason } : {}),
      };
      return { state: withEar({ ...state, ui: { ...state.ui, screen: "confirm", back, pending } }), commands: [] };
    }
  }
}

/** The table the person is looking at: the open table, or the table of the row under the cursor. */
export function focusedTable(state: State): string | undefined {
  const { ui, floor } = state;
  if (ui.screen === "table") return ui.table;
  if (ui.screen === "alert") return floor.alerts.find((item) => item.id === ui.alertId)?.table;
  if (ui.screen === "now" || ui.back === "now") {
    const row = homeRows(floor)[ui.cursor];
    if (row?.kind === "alert") return row.alert.table;
    if (row?.kind === "table") return row.table;
  }
  if (ui.back === "table") return ui.table;
  return undefined;
}

export function currentAlert(state: State): Alert | undefined {
  return state.floor.alerts.find((item) => item.id === state.ui.alertId);
}

function setting(state: State, id: SettingId, now: number): Step {
  switch (id) {
    case "floor":
    case "counter":
      return { state: { ...state, ui: flash(state.ui, id === "counter" ? "Omakase counter" : "Diner floor", now) }, commands: [{ kind: "mode", mode: id }] };
    case "listen": {
      const handsFree = !state.ui.handsFree;
      return { state: { ...state, ui: flash({ ...state.ui, handsFree }, handsFree ? "Hands-free on" : "Hands-free off: hold to talk", now) }, commands: [{ kind: "listen", on: handsFree }] };
    }
    case "icons": {
      const icons = !state.ui.icons;
      return { state: { ...state, ui: flash({ ...state.ui, icons }, icons ? "Icons on" : "Words only", now) }, commands: [{ kind: "icons", on: icons }] };
    }
    case "restart":
      return { state: { ...state, ui: flash(state.ui, "Sample restarted", now) }, commands: [{ kind: "restart" }] };
  }
}

function undo(state: State, now: number): Step | null {
  const undoStep = state.ui.undo;
  if (!undoStep || now >= undoStep.until) return null;
  const ui: Ui = flash({ ...state.ui }, `Undone: ${undoStep.said}`, now);
  delete ui.undo;
  return {
    state: { floor: undoStep.floor, ui },
    commands: [{ kind: "act", action: { type: "kitchen", text: `Undo: ${undoStep.said}` }, floor: undoStep.floor }],
  };
}

/** One input -> next state. `now` is injected so tests and the sample clock agree. */
export function handle(state: State, input: Input, now: number): Step {
  const { ui, floor } = state;
  const none: Step = { state, commands: [] };

  // Push-to-talk works from every screen except while already listening.
  if (input.kind === "hold") {
    if (input.phase === "start" && ui.screen !== "voice") {
      const back = ui.screen === "confirm" || ui.screen === "answer" ? ui.back : ui.screen;
      return { state: { ...state, ui: { ...ui, screen: "voice", back, voice: { phase: "listening", startedAt: now } } }, commands: [{ kind: "mic", on: true }] };
    }
    if (input.phase === "release" && ui.screen === "voice" && ui.voice?.phase === "listening") {
      return { state: { ...state, ui: { ...ui, voice: { phase: "thinking", startedAt: now } } }, commands: [{ kind: "mic", on: false }] };
    }
    return none;
  }

  if (input.kind === "wear" || input.kind === "audio" || input.kind === "exit" || input.kind === "menu") return none;
  if (input.kind === "surface") return input.enter ? { state: maybeInterrupt(state), commands: [] } : none;

  switch (ui.screen) {
    case "voice": {
      // Tap ends a recording too (a temple tap is easier than holding for some people).
      if (input.kind === "tap" && ui.voice?.phase === "listening") {
        return { state: { ...state, ui: { ...ui, voice: { phase: "thinking", startedAt: now } } }, commands: [{ kind: "mic", on: false }] };
      }
      if (input.kind === "double") {
        const next: Ui = { ...ui, screen: ui.back };
        delete next.voice;
        return { state: { ...state, ui: next }, commands: [{ kind: "mic", on: false }] };
      }
      return none;
    }
    case "confirm": {
      if (input.kind === "tap") return commitPending(state, now);
      if (input.kind === "double") {
        const next: Ui = flash({ ...ui, screen: ui.back }, "Cancelled", now);
        delete next.pending;
        return { state: { ...state, ui: next }, commands: [] };
      }
      return none;
    }
    case "answer": {
      if (input.kind === "tap" || input.kind === "double") {
        const next: Ui = { ...ui, screen: ui.back };
        delete next.answer;
        return { state: { ...state, ui: next }, commands: [] };
      }
      return none;
    }
    case "alert": {
      const alert = currentAlert(state);
      if (input.kind === "tap" && alert) {
        const step = act({ ...state, ui: { ...ui, screen: ui.back === "alert" ? homeOf(floor) : ui.back } }, primaryAction(alert, floor), now);
        return { ...step, state: maybeInterrupt(step.state) };
      }
      if (input.kind === "double" || (input.kind === "tap" && !alert)) {
        const next: Ui = { ...ui, screen: ui.back === "alert" ? homeOf(floor) : ui.back };
        delete next.alertId;
        return { state: maybeInterrupt({ ...state, ui: next }), commands: [] };
      }
      return none;
    }
    case "settings": {
      if (input.kind === "up" || input.kind === "down") {
        const cursor = clampCursor(ui.cursor + (input.kind === "down" ? 1 : -1), SETTINGS.length);
        return { state: { ...state, ui: { ...ui, cursor } }, commands: [] };
      }
      if (input.kind === "tap") {
        const id = SETTINGS[ui.cursor];
        return id ? setting({ ...state, ui: { ...ui, screen: ui.back, cursor: 0 } }, id, now) : none;
      }
      if (input.kind === "double") return { state: { ...state, ui: { ...ui, screen: ui.back, cursor: 0 } }, commands: [] };
      return none;
    }
    case "table": {
      const actions = tableActions(floor, ui.table ?? "");
      if (input.kind === "up" || input.kind === "down") {
        const cursor = clampCursor(ui.cursor + (input.kind === "down" ? 1 : -1), actions.length);
        return { state: { ...state, ui: { ...ui, cursor } }, commands: [] };
      }
      if (input.kind === "tap") {
        const chosen = actions[ui.cursor];
        if (!chosen) return none;
        const step = act(state, chosen.action, now);
        const cursor = clampCursor(step.state.ui.cursor, tableActions(step.state.floor, ui.table ?? "").length);
        return { ...step, state: maybeInterrupt({ ...step.state, ui: { ...step.state.ui, cursor } }) };
      }
      if (input.kind === "double") {
        const undone = undo(state, now);
        if (undone) return undone;
        const rows = homeRows(floor);
        const back = Math.max(0, rows.findIndex((row) => row.kind === "table" && row.table === ui.table));
        const next = goHome(state);
        return { state: { ...next, ui: { ...next.ui, cursor: back } }, commands: [] };
      }
      return none;
    }
    case "counter": {
      if (input.kind === "up" || input.kind === "down") {
        const seatCursor = clampCursor(ui.seatCursor + (input.kind === "down" ? 1 : -1), COUNTER_SETTINGS + 1);
        return { state: { ...state, ui: { ...ui, seatCursor } }, commands: [] };
      }
      if (input.kind === "tap") {
        if (ui.seatCursor === COUNTER_SETTINGS) {
          return { state: { ...state, ui: { ...ui, screen: "settings", back: "counter", cursor: 0 } }, commands: [] };
        }
        if (ui.seatCursor === COUNTER_NEXT) {
          const step = act(state, { type: "next-course" }, now);
          return { ...step, state: maybeInterrupt({ ...step.state, ui: { ...step.state.ui, seatCursor: 0 } }) };
        }
        const step = act(state, { type: "seat-done", seat: ui.seatCursor + 1 }, now);
        const counter = step.state.floor.tables[0];
        const allClear = counter?.seats.every((seat) => seat.done) ?? false;
        // Everyone is clear: put the cursor on "next course" so the next tap plates it.
        const seatCursor = allClear ? COUNTER_NEXT : nextEating(step.state.floor, ui.seatCursor);
        return { ...step, state: maybeInterrupt({ ...step.state, ui: { ...step.state.ui, seatCursor } }) };
      }
      if (input.kind === "double") {
        const undone = undo(state, now);
        return undone ?? { state, commands: [{ kind: "exit" }] };
      }
      return none;
    }
    case "now": {
      const rows = homeRows(floor);
      if (input.kind === "up" || input.kind === "down") {
        const cursor = clampCursor(ui.cursor + (input.kind === "down" ? 1 : -1), rows.length);
        return { state: { ...state, ui: { ...ui, cursor } }, commands: [] };
      }
      if (input.kind === "tap") {
        const row = rows[ui.cursor];
        if (!row) return none;
        if (row.kind === "alert") {
          const step = act(state, primaryAction(row.alert, floor), now);
          const cursor = clampCursor(ui.cursor, homeRows(step.state.floor).length);
          return { ...step, state: maybeInterrupt({ ...step.state, ui: { ...step.state.ui, cursor } }) };
        }
        if (row.kind === "table") {
          return { state: { ...state, ui: { ...ui, screen: "table", back: "now", table: row.table, cursor: 0 } }, commands: [] };
        }
        if (row.id === "counter" || row.id === "floor") return setting(state, row.id, now);
        return setting(state, row.id, now);
      }
      if (input.kind === "double") {
        const undone = undo(state, now);
        return undone ?? { state, commands: [{ kind: "exit" }] };
      }
      return none;
    }
  }
}

/** After marking a seat clear, move to the next seat still eating (wrapping), or stay. */
function nextEating(floor: Floor, from: number): number {
  const seats = floor.tables[0]?.seats ?? [];
  for (let step = 1; step <= seats.length; step++) {
    const index = (from + step) % seats.length;
    if (seats[index] && !seats[index]!.done) return index;
  }
  return from;
}
