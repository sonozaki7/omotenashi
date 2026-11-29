import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply, deriveAlerts, primaryAction, refresh } from "../../../shared/engine";
import { counterFloor, dinerFloor, sampleScript } from "../../../shared/sample";

const T0 = Date.UTC(2026, 10, 28, 23, 42);
const diner = () => refresh(dinerFloor(T0), T0);
const counter = () => refresh(counterFloor(T0), T0);

test("diner sample starts with a sorted queue: check request before refills, nothing severe yet", () => {
  const floor = diner();
  assert.ok(floor.alerts.length >= 3);
  assert.equal(floor.alerts.some((alert) => alert.priority === 4), false, "no allergy clash at the start");
  const priorities = floor.alerts.map((alert) => alert.priority);
  assert.deepEqual(priorities, [...priorities].sort((a, b) => b - a));
  assert.ok(floor.alerts.some((alert) => alert.kind === "request" && alert.table === "6"), "table 6 wants the check");
  assert.ok(floor.alerts.some((alert) => alert.kind === "check-in" && alert.table === "7"), "table 7 has not been visited for 14 minutes");
  assert.ok(floor.alerts.some((alert) => alert.kind === "arriving"), "the Park booking is due");
});

test("a ticket that clashes with a seat's severe allergy is a priority-4 alert with the menu's own swap", () => {
  const { floor, effects } = apply(diner(), { type: "order", table: "4", seat: 2, dish: "chowder" }, T0 + 1000);
  const alert = floor.alerts[0]!;
  assert.equal(alert.kind, "allergy");
  assert.equal(alert.priority, 4);
  assert.equal(alert.table, "4");
  assert.equal(alert.seat, 2);
  assert.equal(alert.swapTo, "tomato-soup");
  assert.match(alert.text, /Shellfish: Clam chowder > Tomato soup/);
  assert.deepEqual(effects, [], "draft must not send a ticket");
  assert.equal(floor.tables.find((table) => table.id === "4")?.orders.at(-1)?.status, "draft");
  const blocked = apply(floor, { type: "fire", table: "4" }, T0 + 1500);
  assert.deepEqual(blocked.effects, [], "a severe conflict blocks sending");
  assert.match(blocked.said, /severe allergen conflict/);

  const acknowledged = apply(floor, primaryAction(alert, floor), T0 + 2000);
  assert.deepEqual(acknowledged.effects, [], "acknowledgement must not send a substitution");
  assert.equal(acknowledged.floor.tables.find(t => t.id === "4")?.orders.at(-1)?.dish, "chowder");
  const stillBlocked = apply(acknowledged.floor, { type: "fire", table: "4" }, T0 + 3000);
  assert.deepEqual(stillBlocked.effects, []);
  assert.match(stillBlocked.said, /severe allergen conflict/, "acknowledging does not clear the restriction");
});

test("the same dish for a seat without the allergy raises nothing", () => {
  const { floor } = apply(diner(), { type: "order", table: "4", seat: 1, dish: "chowder" }, T0);
  assert.equal(floor.alerts.some((alert) => alert.kind === "allergy"), false);
});

test("table flow: up -> served -> check -> paid -> reset", () => {
  let floor = apply(diner(), { type: "up", table: "2" }, T0).floor;
  const up = floor.alerts.find((alert) => alert.kind === "food-up" && alert.table === "2");
  assert.ok(up);
  assert.match(up.text, /Food up: Wings \+3/);
  floor = apply(floor, primaryAction(up, floor), T0).floor;
  assert.equal(floor.tables.find((table) => table.id === "2")?.state, "eating");
  floor = apply(floor, { type: "check", table: "2" }, T0).floor;
  floor = apply(floor, { type: "paid", table: "2" }, T0).floor;
  assert.equal(floor.tables.find((table) => table.id === "2")?.state, "dirty");
  floor = apply(floor, { type: "clear", table: "2" }, T0).floor;
  assert.equal(floor.tables.find((table) => table.id === "2")?.state, "open");
});

test("seating a booked table brings the booking's allergies onto the seats", () => {
  const floor = diner();
  const arriving = floor.alerts.find((alert) => alert.kind === "arriving")!;
  const { floor: seated } = apply(floor, primaryAction(arriving, floor), T0);
  const table = seated.tables.find((item) => item.id === "5")!;
  assert.equal(table.party, "Park");
  assert.equal(table.seats.length, 5);
  assert.deepEqual(table.seats[0]?.restrictions, [{ allergen: "treenut", severity: "severe" }]);
  // Pecan pie for that seat would now be flagged, with the sundae as the swap.
  const pie = apply(seated, { type: "order", table: "5", seat: 1, dish: "pie" }, T0).floor;
  assert.equal(pie.alerts[0]?.swapTo, "sundae");
});

test("unknown tables and dishes change nothing and say why", () => {
  const floor = diner();
  assert.equal(apply(floor, { type: "serve", table: "99" }, T0).said, "No table 99");
  const missing = apply(floor, { type: "order", table: "4", dish: "lobster" }, T0);
  assert.match(missing.said, /Not on the menu/);
  assert.deepEqual(missing.floor.tables, floor.tables);
});

test("86 marks the dish out and refuses new orders for it", () => {
  const out = apply(diner(), { type: "out", dish: "pie" }, T0).floor;
  assert.ok(out.alerts.some((alert) => alert.kind === "out"));
  assert.match(apply(out, { type: "order", table: "1", dish: "pie" }, T0).said, /86/);
});

test("omakase: the next course's clash shows before it is plated, with the swap", () => {
  const floor = counter();
  const hotate = floor.alerts.find((alert) => alert.id === "allergy:c4:3");
  assert.ok(hotate, "seat 3 cannot have the scallop course");
  assert.equal(hotate.priority, 4);
  assert.equal(hotate.swapTo, "kanpachi");
  const acknowledged = apply(floor, primaryAction(hotate, floor), T0);
  assert.equal(acknowledged.floor.tables[0]?.seats[2]?.swaps.c4, undefined);
  assert.deepEqual(acknowledged.effects, []);
});

test("omakase: when every seat is clear the queue says plate the next course", () => {
  let floor = counter();
  floor = apply(floor, { type: "seat-done", seat: 3 }, T0).floor;
  floor = apply(floor, { type: "seat-done", seat: 6 }, T0).floor;
  const clear = floor.alerts.find((alert) => alert.kind === "course-clear");
  assert.ok(clear);
  assert.match(clear.text, /All clear: plate Hotate/);
  const next = apply(floor, primaryAction(clear, floor), T0 + 5000);
  assert.equal(next.floor.course, 3);
  assert.equal(next.floor.tables[0]?.seats.every((seat) => !seat.done), true);
  assert.equal(next.effects[0]?.kind, "course");
});

test("omakase: a celiac guest with no gluten-free anago gets 'no swap on menu', not a silent pass", () => {
  let floor = counter();
  floor = { ...floor, course: 9 };
  floor = refresh(floor, T0);
  const anago = floor.alerts.find((alert) => alert.id === "allergy:c11:6");
  assert.ok(anago);
  assert.match(anago.text, /no swap on menu/);
  assert.equal(anago.swapTo, undefined);
});

test("ack hides an alert for good", () => {
  const floor = diner();
  const first = floor.alerts[0]!;
  const acked = apply(floor, { type: "ack", alert: first.id }, T0).floor;
  assert.equal(acked.alerts.some((alert) => alert.id === first.id), false);
  assert.equal(deriveAlerts(acked).some((alert) => alert.id === first.id), false);
});

test("the sample scripts only use actions the engine accepts", () => {
  for (const mode of ["floor", "counter"] as const) {
    let floor = mode === "floor" ? diner() : counter();
    for (const step of sampleScript(mode)) {
      const result = apply(floor, step.action, T0 + step.at);
      assert.doesNotMatch(result.said, /^No |Not on the menu/, `${mode}: ${JSON.stringify(step.action)}`);
      floor = result.floor;
    }
  }
});
