import { strict as assert } from "node:assert";
import { test } from "node:test";
import { apply, deriveAlerts, primaryAction, refresh } from "../../../shared/engine";
import { answerMenuQuestion, normalize, parseIntent, validateAction } from "../../../shared/intents";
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
  assert.equal(effects[0]?.kind, "ticket");

  const fix = primaryAction(alert, floor);
  assert.deepEqual(fix, { type: "swap", table: "4", seat: 2, from: "chowder", to: "tomato-soup" });
  const swapped = apply(floor, fix, T0 + 2000);
  assert.equal(swapped.floor.alerts.some((item) => item.kind === "allergy"), false, "the clash is gone");
  assert.equal(swapped.effects[0]?.kind, "swap", "the kitchen hears about the swap");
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
  const swapped = apply(floor, primaryAction(hotate, floor), T0).floor;
  assert.equal(swapped.tables[0]?.seats[2]?.swaps.c4, "kanpachi");
  assert.equal(swapped.alerts.some((alert) => alert.id === "allergy:c4:3"), false);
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

// --- intents

test("normalize turns spoken numbers into digits after table and seat", () => {
  assert.equal(normalize("Table four, seat two!"), "table 4 seat 2");
  assert.equal(normalize("eighty-six the pie"), "86 the pie");
});

test("common floor phrases become the right action", () => {
  const floor = diner();
  const cases: [string, unknown][] = [
    ["table four wants the check", { type: "request", table: "4", kind: "check" }],
    ["Table 7 needs a refill", { type: "request", table: "7", kind: "refill" }],
    ["table 4 seat 2 is allergic to shellfish", { type: "restrict", table: "4", seat: 2, allergen: "shellfish", severity: "severe" }],
    ["seat three no gluten", { type: "restrict", table: "1", seat: 3, allergen: "gluten", severity: "avoid" }],
    ["86 the pecan pie", { type: "out", dish: "pie" }],
    ["table six party of four", { type: "seat", table: "6", guests: 4 }],
    ["fire table 2", { type: "fire", table: "2" }],
    ["table 2 served", { type: "serve", table: "2" }],
    ["table 4 seat 2 clam chowder", { type: "order", table: "4", seat: 2, dish: "chowder" }],
    ["table 4 it's her birthday", { type: "tag", table: "4", tag: "birthday" }],
  ];
  for (const [phrase, action] of cases) {
    const intent = parseIntent(phrase, floor, { table: "1" });
    assert.deepEqual(intent?.action, action, phrase);
    assert.equal(intent?.via, "rules", phrase);
  }
});

test("a phrase the rules cannot place becomes a note on the table you are looking at", () => {
  const intent = parseIntent("they are celebrating a promotion, bring candles", diner(), { table: "7" });
  assert.equal(intent?.via, "note");
  assert.equal(intent?.action.type, "note");
  assert.equal(parseIntent("hello", diner(), {}), null, "no table, no guess");
});

test("counter phrases", () => {
  const floor = counter();
  assert.deepEqual(parseIntent("next course", floor)?.action, { type: "next-course" });
  assert.deepEqual(parseIntent("seat five finished", floor)?.action, { type: "seat-done", seat: 5 });
  assert.deepEqual(parseIntent("eighty six uni", floor)?.action, { type: "out", dish: "uni" });
  assert.deepEqual(parseIntent("seat 4 no dairy", floor)?.action, { type: "restrict", table: "counter", seat: 4, allergen: "dairy", severity: "avoid" });
});

test("menu questions are answered from the allergen matrix", () => {
  const floor = diner();
  assert.equal(answerMenuQuestion("does the chowder have shellfish", floor)?.verdict, "yes");
  assert.equal(answerMenuQuestion("does the salmon have dairy?", floor)?.verdict, "no");
  assert.equal(answerMenuQuestion("what's in the pecan pie", floor)?.verdict, "list");
  assert.equal(answerMenuQuestion("table 4 wants the check", floor), null);
});

test("validateAction rejects made-up tables, dishes and allergens", () => {
  const floor = diner();
  assert.equal(validateAction({ type: "order", table: "4", dish: "lobster" }, floor), null);
  assert.equal(validateAction({ type: "order", table: "44", dish: "pie" }, floor), null);
  assert.equal(validateAction({ type: "restrict", table: "4", allergen: "mustard", severity: "severe" }, floor), null);
  assert.deepEqual(validateAction({ type: "order", table: "4", dish: "pie", seat: 2 }, floor), { type: "order", table: "4", dish: "pie", seat: 2 });
  assert.equal(validateAction({ type: "rm -rf" }, floor), null);
});
