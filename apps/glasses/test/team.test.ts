import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply, channelById, primaryAction, refresh, unreadCount } from "../../../shared/engine";
import { handoverText } from "../../../shared/handover";
import { counterFloor, dinerFloor } from "../../../shared/sample";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const diner = () => refresh(dinerFloor(T0), T0);
const counter = () => refresh(counterFloor(T0), T0);

test("channels resolve by id, name or a spoken alias", () => {
  const floor = counter();
  assert.equal(channelById(floor, "kitchen")?.name, "Back kitchen");
  assert.equal(channelById(floor, "the back")?.id, "kitchen");
  assert.equal(channelById(floor, "Manager")?.id, "manager");
  assert.equal(channelById(floor, "housekeeping"), undefined);
});

test("a sent message is pending, tells the server where to post it, and only moves forward", () => {
  const sent = apply(counter(), { type: "message", channel: "the back", text: " Two more uni for seat 5 ", seat: 5 }, T0 + 1000);
  const message = sent.floor.messages[0]!;
  assert.equal(message.dir, "out");
  assert.equal(message.channel, "kitchen");
  assert.equal(message.text, "Two more uni for seat 5");
  assert.equal(message.status, "pending");
  assert.deepEqual(sent.effects, [{ kind: "message", channel: "kitchen", id: message.id, text: "Two more uni for seat 5" }]);
  assert.equal(sent.said, "To Back kitchen");

  const seen = apply(sent.floor, { type: "message-status", id: message.id, status: "seen" }, T0 + 2000);
  assert.equal(seen.floor.messages[0]!.status, "seen");
  assert.equal(seen.said, "Back kitchen: seen");
  const late = apply(seen.floor, { type: "message-status", id: message.id, status: "sent" }, T0 + 3000);
  assert.equal(late.floor.messages[0]!.status, "seen", "a late 'sent' never undoes 'seen'");
});

test("an unknown channel or an empty message changes nothing", () => {
  const floor = counter();
  const unknown = apply(floor, { type: "message", channel: "housekeeping", text: "towels" }, T0);
  assert.equal(unknown.floor.messages.length, 0);
  assert.equal(unknown.effects.length, 0);
  assert.match(unknown.said, /No team chat/);
  assert.equal(apply(floor, { type: "message", channel: "kitchen", text: "   " }, T0).floor.messages.length, 0);
});

test("an incoming message is an alert until it is seen, then stays in the inbox", () => {
  const arrived = apply(counter(), { type: "inbox", channel: "kitchen", from: "Ken", text: "Uni tray 2 at 8:15" }, T0 + 1000);
  assert.equal(unreadCount(arrived.floor), 1);
  const alert = arrived.floor.alerts.find((item) => item.kind === "message");
  assert.ok(alert);
  assert.equal(alert.text, "Back kitchen: Uni tray 2 at 8:15");
  assert.equal(alert.priority, 2);
  const read = apply(arrived.floor, primaryAction(alert, arrived.floor), T0 + 2000);
  assert.equal(unreadCount(read.floor), 0);
  assert.equal(read.floor.alerts.some((item) => item.kind === "message"), false);
  assert.equal(read.floor.messages.length, 1);
});

test("notes: a seat note lands on the guest and in the shift list; no table means a shift note", () => {
  const seatNote = apply(counter(), { type: "note", table: "counter", seat: 3, text: "Prefers less rice" }, T0 + 1000);
  const seat = seatNote.floor.tables[0]!.seats.find((item) => item.n === 3)!;
  assert.ok(seat.notes.includes("Prefers less rice"));
  assert.deepEqual(seatNote.floor.notes.map(({ text, seat: n }) => ({ text, n })), [{ text: "Prefers less rice", n: 3 }]);
  assert.equal(seatNote.effects[0]!.text, "S3: Prefers less rice");

  const shift = apply(diner(), { type: "note", text: "Order more lemons" }, T0 + 1000);
  assert.equal(shift.floor.notes[0]!.table, undefined);
  assert.equal(shift.effects[0]!.text, "Shift: Order more lemons");
  assert.match(apply(diner(), { type: "note", table: "99", text: "x" }, T0).said, /No table 99/);
});

test("the handover names the course, severe allergies, swaps, notes and anything still open", () => {
  let floor = counter();
  floor = apply(floor, { type: "note", table: "counter", seat: 3, text: "Prefers less rice" }, T0 + 1000).floor;
  floor = apply(floor, { type: "message", channel: "kitchen", text: "Two more uni" }, T0 + 2000).floor;
  const text = handoverText(floor);
  assert.match(text, /^Handover: Sushi Kaito/);
  assert.match(text, /Course 3\/14/);
  assert.match(text, /S3 .*shellfish \(severe\)/);
  assert.match(text, /S6 .*>/, "seat 6's gluten-free swap is listed");
  assert.match(text, /Note, S3: Prefers less rice/);
  assert.match(text, /Not yet seen by Back kitchen: Two more uni/);
});
