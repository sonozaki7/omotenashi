import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Mode } from "../../../shared/contract";
import { apply, refresh, unreadCount } from "../../../shared/engine";
import { sampleFloor } from "../../../shared/sample";
import { ambient, entries, handle, initialUi, maybeInterrupt, type State } from "../src/model";
import { hudFor } from "../src/hud";

const T = 1_800_000;
const start = (mode: Mode = "counter"): State => ({ floor: refresh(sampleFloor(mode, T), T), ui: initialUi(mode, "sample") });
const move = (s: State, kind: "tap" | "double" | "up" | "down") => handle(s, { kind }, T);
function select(s: State, pattern: RegExp): State {
  const index = entries(s).findIndex((entry) => pattern.test(entry.label));
  assert.ok(index >= 0, `${pattern} in ${s.ui.screen}`);
  for (let i = s.ui.cursor; i < index; i++) s = move(s, "down").state;
  for (let i = s.ui.cursor; i > index; i--) s = move(s, "up").state;
  return s;
}
const open = (s: State, pattern: RegExp) => move(select(s, pattern), "tap").state;
const words = (s: State) => hudFor(s).text.map((box) => box.content).join("\n");

test("course browsing, holds, recorded swap and plating are reachable with the ring", () => {
  let state = maybeInterrupt(start());
  assert.equal(state.ui.screen, "alert");
  state = move(state, "double").state; // inspect the hold on the course before accepting it
  const now = open(state, /^Now:/);
  assert.match(words(now), /3\/14/);
  assert.match(words(now), /Out 4m.*Target 4m/);
  let next = move(now, "down").state;
  assert.equal(next.ui.index, 3);
  assert.match(words(next), /S3 HOLD/);
  assert.equal(move(next, "up").state.ui.index, 2);
  let actions = move(next, "tap").state;
  assert.equal(entries(actions).some((row) => row.action?.type === "next-course"), false);
  next = open(actions, /S3 HOLD/);
  assert.equal(next.floor.tables[0]!.seats[2]!.swaps.c4, "kanpachi");
  assert.match(words(next), /S3 Kanpachi/);
  actions = move(next, "tap").state;
  const plated = open(actions, /^Plate Hotate/);
  assert.equal(plated.floor.course, 3);
  // The next course (crab custard) has its own severe hold.
  assert.equal(plated.ui.screen, "alert");
  const back = move(plated, "double").state;
  assert.equal(back.ui.screen, "course");
  assert.equal(move(back, "double").state.ui.screen, "counter");
});

test("guest cards scroll seat by seat; double tap returns to the selected row", () => {
  const home = select(move(maybeInterrupt(start()), "double").state, /^S3 /);
  const guest = move(home, "tap").state;
  assert.match(words(guest), /Seat 3.*Ms. Chen/);
  assert.match(words(guest), /Shellfish \(severe\)/);
  const previous = move(guest, "up").state;
  assert.equal(previous.ui.seat, 2);
  assert.equal(move(previous, "down").state.ui.seat, 3);
  assert.equal(move(guest, "double").state.ui.cursor, home.ui.cursor);
  const note = ambient(previous, "note prefers less rice", T).state.ui.pending?.action;
  assert.deepEqual(note, { type: "note", table: "counter", seat: 2, text: "Prefers less rice" });
  const hand = open(start(), /^S7 /);
  assert.match(words(hand), /Left-handed: angle nigiri left/);
  assert.match(words(hand), /3 visits.*Sep 21.*Kohada/);
  const done = open(move(guest, "tap").state, /Mark clear/);
  assert.equal(done.floor.tables[0]?.seats[2]?.done, true);
});

test("diner table highlights its next service step; both menu and orders open a dish", () => {
  const table = open(start("floor"), /^Table 4$/);
  assert.match(words(table), /Next: Wait for kitchen/);
  assert.match(words(table), /Coach: Keep guests informed/);
  const ordered = open(table, /Salmon/);
  assert.equal(ordered.ui.screen, "dish");
  assert.equal(ordered.ui.subject, "salmon");
  assert.match(words(ordered), /Contains: Fish/);
  assert.equal(move(ordered, "down").state.ui.subject, "burger-gf");
  const menu = open(start("floor"), /^Menu$/);
  const chowder = open(menu, /^Clam chowder$/);
  assert.equal(chowder.ui.subject, "chowder");
  assert.match(words(chowder), /Shellfish, Dairy,\s+Gluten/);
  assert.deepEqual(move(start("floor"), "double").commands, [{ kind: "exit" }]);
});

test("Coach defaults on in Practice, browses cards, and can be disabled from Settings", () => {
  const home = start("floor");
  const coach = open(home, /^Coach$/);
  const glossary = open(coach, /^Glossary$/);
  assert.match(words(glossary), /The pass/);
  assert.match(words(move(glossary, "down").state), /86 \/ Out/);
  assert.equal(move(glossary, "double").state.ui.screen, "coach");
  const settings = select(open(home, /^Settings$/), /^Coach: on$/);
  const off = move(settings, "tap");
  assert.deepEqual(off.commands, [{ kind: "coach", on: false }]);
  const backHome = move(off.state, "double").state;
  assert.equal(entries(backHome).some((row) => row.label === "Coach"), false);
  assert.doesNotMatch(words(open(backHome, /^Table 4$/)), /Coach:/);
});

test("quick reply sends to the selected channel and marks just that message read", () => {
  const home = start("floor");
  const floor = apply(apply(home.floor, { type: "inbox", channel: "host", text: "Park party is early" }, T - 1).floor,
    { type: "inbox", channel: "kitchen", text: "Salmon 4 min" }, T).floor;
  const inbox = open({ ...home, floor }, /^Messages/);
  assert.match(words(inbox), /2 new/);
  const incoming = open(inbox, /Kitchen - Salmon/);
  const reply = move(select(incoming, /^On it$/), "tap");
  assert.equal(reply.state.ui.screen, "messages");
  assert.equal(unreadCount(reply.state.floor), 1);
  assert.equal(reply.state.floor.messages[0]?.text, "On it");
  assert.deepEqual(reply.commands.map((command) => command.kind === "act" ? command.action.type : command.kind), ["message", "read"]);
  const channels = open(reply.state, /^New message$/);
  const ptt = move(select(channels, /^Bar$/), "tap");
  assert.deepEqual(ptt.commands, [{ kind: "mic", on: true }]);
  assert.equal(ptt.state.ui.screen, "voice");
  assert.deepEqual(ambient(ptt.state, "Two lemonades, please.", T).state.ui.pending?.action, {
    type: "message", channel: "bar", text: "2 lemonades, please.",
  });
});

test("notes expose handover as a source command, and recent seat notes can be opened", () => {
  const home = start("floor");
  const floor = apply(home.floor, { type: "note", table: "4", seat: 2, text: "Prefers the booth" }, T).floor;
  const notes = open({ ...home, floor }, /^Notes$/);
  assert.deepEqual(move(notes, "tap").commands, [{ kind: "handover" }]);
  assert.match(words(open(notes, /^Table 4/)), /Prefers the booth/);
});

test("handover messages can be paged without losing the last line", () => {
  const home = start("floor");
  const text = `Header\n${"W".repeat(330)}\nThe final line.`;
  const floor = apply(home.floor, { type: "message", channel: "manager", text }, T).floor;
  const inbox = open({ ...home, floor }, /^Messages/);
  const body = open(open(inbox, /^Manager - /), /^Read full message$/);
  assert.match(words(body), /Manager · 1\/2/);
  const last = move(body, "down").state;
  assert.match(words(last), /The final line/);
  assert.equal(move(last, "down").state.ui.index, 1);
  assert.equal(move(move(last, "up").state, "double").state.ui.screen, "replies");
});
