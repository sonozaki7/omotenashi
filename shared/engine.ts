// The restaurant as a pure state machine. Every surface (glasses, website simulator, server) runs this
// same code, so a tap on the glasses and a Telegram button in the kitchen change the floor the same way.
//
// `apply(floor, action, now)` returns a new floor plus the effects the kitchen should hear about.
// `refresh(floor, now)` recomputes the alert queue: alerts are derived from the floor, never stored
// separately, so they cannot drift from what is actually true.

import {
  ALLERGEN_NAME,
  REQUEST_NAME,
  type Action,
  type Alert,
  type AllergenId,
  type Dish,
  type Effect,
  type Channel,
  type Floor,
  type OrderLine,
  type Restriction,
  type Seat,
  type Table,
  type TeamMessage,
} from "./contract.js";

const MIN = 60_000;
/** A seated table nobody visited for this long gets a check-in alert. */
const CHECK_IN_AFTER = 12 * MIN;
/** A reservation shows up in the queue this long before its time. */
const ARRIVING_WINDOW = 10 * MIN;
/** Kitchen and 86 notes stay in the queue this long. */
const FYI_FOR = 3 * MIN;
/** Counter: a guest still eating this long after the others finished is "slow" (you may hold the next course). */
const SLOW_AFTER = 3 * MIN;
/** An unread team message stays in the queue this long (it stays unread in the inbox after that). */
const MESSAGE_FOR = 10 * MIN;
/** How many team messages and notes a floor keeps. */
const MESSAGES_KEPT = 40;
const NOTES_KEPT = 60;

export function dishById(floor: Floor, id: string | undefined): Dish | undefined {
  return id ? floor.menu.find((dish) => dish.id === id) : undefined;
}

export function tableById(floor: Floor, id: string | undefined): Table | undefined {
  return id ? floor.tables.find((table) => table.id === id) : undefined;
}

/** A team chat by id, or by its name or a spoken alias ("back" for the kitchen). */
export function channelById(floor: Floor, id: string | undefined): Channel | undefined {
  if (!id) return undefined;
  const exact = floor.channels.find((channel) => channel.id === id);
  if (exact) return exact;
  const key = id.trim().toLowerCase();
  return floor.channels.find((channel) =>
    channel.id === key || channel.name.toLowerCase() === key || (channel.aliases ?? []).some((alias) => alias.toLowerCase() === key));
}

/** Unread incoming team messages, for one channel or all of them. */
export function unreadCount(floor: Floor, channel?: string): number {
  return floor.messages.filter((message) => message.dir === "in" && !message.read && (!channel || message.channel === channel)).length;
}

export function dishName(floor: Floor, id: string | undefined): string {
  return dishById(floor, id)?.short ?? id ?? "";
}

/** Restrictions that matter for food safety. `pref` is a dislike and never raises an alert. */
function serious(restrictions: readonly Restriction[]): Restriction[] {
  return restrictions.filter((item) => item.severity !== "pref");
}

/** The allergens of `dish` that `seat` cannot have, most severe first. */
export function clashes(dish: Dish | undefined, seat: Seat | undefined): Restriction[] {
  if (!dish || !seat) return [];
  return serious(seat.restrictions)
    .filter((item) => dish.allergens.includes(item.allergen))
    .sort((a, b) => (a.severity === "severe" ? 0 : 1) - (b.severity === "severe" ? 0 : 1));
}

/** A menu-listed alternative without a known ingredient clash; kitchen verification is still required. */
export function safeSwap(floor: Floor, dish: Dish | undefined, seat: Seat | undefined): Dish | undefined {
  if (!dish || !seat) return undefined;
  for (const restriction of clashes(dish, seat)) {
    const sub = dishById(floor, dish.subs?.[restriction.allergen]);
    if (sub && !sub.out && clashes(sub, seat).length === 0) return sub;
  }
  return undefined;
}

function currentCourseDish(floor: Floor, seat?: Seat, offset = 0): Dish | undefined {
  const course = floor.courses[floor.course + offset];
  if (!course) return undefined;
  return dishById(floor, seat?.swaps[course.id] ?? course.dish);
}

// ---------------------------------------------------------------------------------------------------
// Alerts

function allergyAlerts(floor: Floor): Alert[] {
  const alerts: Alert[] = [];
  if (floor.mode === "counter") {
    const counter = floor.tables[0];
    if (!counter) return alerts;
    // The next course, before it is plated: this is the moment a swap is still free.
    for (const offset of [0, 1]) {
      const course = floor.courses[floor.course + offset];
      if (!course) continue;
      for (const seat of counter.seats) {
        const dish = currentCourseDish(floor, seat, offset);
        const hits = clashes(dish, seat);
        if (!dish || hits.length === 0) continue;
        const swap = safeSwap(floor, dish, seat);
        const first = hits[0]!;
        alerts.push({
          id: `allergy:${course.id}:${seat.n}`,
          kind: "allergy",
          table: counter.id,
          seat: seat.n,
          dish: dish.id,
          text: swap
            ? `S${seat.n} ${ALLERGEN_NAME[first.allergen]}: ${dish.short} > ${swap.short}`
            : `S${seat.n} ${ALLERGEN_NAME[first.allergen]}: ${dish.short}, no swap on menu`,
          at: floor.courseAt ?? floor.now,
          priority: first.severity === "severe" ? 4 : 3,
          ...(swap ? { swapTo: swap.id } : {}),
        });
      }
    }
    return alerts;
  }
  for (const table of floor.tables) {
    for (const line of table.orders) {
      if (line.status === "served") continue;
      const dish = dishById(floor, line.dish);
      const targets = line.seat ? table.seats.filter((seat) => seat.n === line.seat) : table.seats;
      for (const seat of targets) {
        const hits = clashes(dish, seat);
        if (!dish || hits.length === 0) continue;
        const swap = safeSwap(floor, dish, seat);
        const first = hits[0]!;
        alerts.push({
          id: `allergy:${table.id}:${line.id}:${seat.n}`,
          kind: "allergy",
          table: table.id,
          seat: seat.n,
          dish: dish.id,
          text: swap
            ? `S${seat.n} ${ALLERGEN_NAME[first.allergen]}: ${dish.short} > ${swap.short}`
            : `S${seat.n} ${ALLERGEN_NAME[first.allergen]} in ${dish.short}`,
          at: line.at,
          priority: first.severity === "severe" ? 4 : 3,
          ...(swap ? { swapTo: swap.id } : {}),
        });
      }
    }
  }
  return alerts;
}

function floorAlerts(floor: Floor, now: number): Alert[] {
  const alerts: Alert[] = [];
  for (const table of floor.tables) {
    const up = table.orders.filter((line) => line.status === "up");
    if (up.length > 0) {
      const first = dishName(floor, up[0]!.dish);
      alerts.push({
        id: `up:${table.id}:${up.map((line) => line.id).join(",")}`,
        kind: "food-up",
        table: table.id,
        text: up.length > 1 ? `Food up: ${first} +${up.length - 1}` : `Food up: ${first}`,
        at: Math.min(...up.map((line) => line.upAt ?? now)),
        priority: 3,
      });
    }
    for (const request of table.requests) {
      alerts.push({
        id: `req:${table.id}:${request.id}`,
        kind: "request",
        table: table.id,
        text: REQUEST_NAME[request.kind],
        at: request.at,
        priority: request.kind === "check" || request.kind === "help" ? 3 : 2,
      });
    }
    const seated = table.state === "seated" || table.state === "ordered" || table.state === "eating";
    const touched = table.touchedAt ?? table.seatedAt ?? now;
    if (seated && table.requests.length === 0 && up.length === 0 && now - touched >= CHECK_IN_AFTER) {
      alerts.push({
        id: `visit:${table.id}:${touched}`,
        kind: "check-in",
        table: table.id,
        text: `Check in: ${Math.floor((now - touched) / MIN)}m`,
        at: touched + CHECK_IN_AFTER,
        priority: 2,
      });
    }
  }
  for (const booking of floor.reservations) {
    if (booking.arrived || booking.at - now > ARRIVING_WINDOW) continue;
    const severe = booking.restrictions.find((item) => item.severity === "severe");
    alerts.push({
      id: `arriving:${booking.id}`,
      kind: "arriving",
      table: booking.table,
      text: `${booking.name} x${booking.guests}${severe ? ` · ${ALLERGEN_NAME[severe.allergen]}` : ""}`,
      at: booking.at,
      priority: 2,
    });
  }
  return alerts;
}

function counterAlerts(floor: Floor, now: number): Alert[] {
  const counter = floor.tables[0];
  if (!counter) return [];
  const alerts: Alert[] = [];
  const course = floor.courses[floor.course];
  const next = floor.courses[floor.course + 1];
  const eating = counter.seats.filter((seat) => !seat.done);
  if (course && eating.length === 0) {
    const swaps = counter.seats.filter((seat) => next && seat.swaps[next.id]).length;
    alerts.push({
      id: `clear:${course.id}`,
      kind: "course-clear",
      table: counter.id,
      dish: next?.dish,
      text: next
        ? `All clear: plate ${dishName(floor, next.dish)}${swaps ? ` (${swaps} swap${swaps > 1 ? "s" : ""})` : ""}`
        : "All clear: last course done",
      at: Math.max(...counter.seats.map((seat) => seat.doneAt ?? now)),
      priority: 3,
    });
  } else if (course) {
    const finished = counter.seats.filter((seat) => seat.done);
    const half = finished.length >= counter.seats.length / 2;
    const since = Math.max(...finished.map((seat) => seat.doneAt ?? 0), 0);
    if (half && eating.length > 0 && now - since >= SLOW_AFTER) {
      const names = eating.map((seat) => `S${seat.n}`).join(" ");
      alerts.push({
        id: `slow:${course.id}:${eating.map((seat) => seat.n).join("")}`,
        kind: "check-in",
        table: counter.id,
        seat: eating[0]?.n,
        text: `${names} still eating: hold next`,
        at: since + SLOW_AFTER,
        priority: 2,
      });
    }
  }
  return alerts;
}

function fyiAlerts(floor: Floor, now: number): Alert[] {
  const alerts: Alert[] = [];
  for (const message of floor.messages) {
    if (message.dir !== "in" || message.read || now - message.at > MESSAGE_FOR) continue;
    const channel = channelById(floor, message.channel);
    alerts.push({
      id: `msg:${message.id}`,
      kind: "message",
      ...(message.table ? { table: message.table } : {}),
      ...(message.seat !== undefined ? { seat: message.seat } : {}),
      text: `${channel?.name ?? message.channel}: ${message.text}`,
      at: message.at,
      priority: 2,
    });
  }
  for (const message of floor.kitchen) {
    if (now - message.at > FYI_FOR) continue;
    alerts.push({
      id: `kitchen:${message.at}:${message.text.length}`,
      kind: message.text.startsWith("86 ") ? "out" : "kitchen",
      text: message.text,
      at: message.at,
      priority: 1,
    });
  }
  return alerts;
}

/** Highest priority first, then oldest first: the thing that has waited longest at the top of its band. */
function sortAlerts(alerts: Alert[]): Alert[] {
  return [...alerts].sort((a, b) => b.priority - a.priority || a.at - b.at || a.id.localeCompare(b.id));
}

export function deriveAlerts(floor: Floor, now = floor.now): Alert[] {
  const all = [
    ...allergyAlerts(floor),
    ...(floor.mode === "counter" ? counterAlerts(floor, now) : floorAlerts(floor, now)),
    ...fyiAlerts(floor, now),
  ];
  const acked = new Set(floor.acked);
  return sortAlerts(all.filter((alert) => !acked.has(alert.id)));
}

export function refresh(floor: Floor, now = floor.now): Floor {
  return { ...floor, now, alerts: deriveAlerts({ ...floor, now }, now) };
}

// ---------------------------------------------------------------------------------------------------
// Actions

function clone(floor: Floor): Floor {
  return structuredClone(floor);
}

function nextId(floor: Floor, prefix: string): string {
  floor.seq += 1;
  return `${prefix}${floor.seq}`;
}

function seatFor(table: Table, n: number | undefined): Seat | undefined {
  if (table.seats.length === 0) {
    table.seats.push({ n: 1, restrictions: [], tags: [], notes: [], swaps: {} });
  }
  if (n === undefined) return table.seats[0];
  let seat = table.seats.find((item) => item.n === n);
  if (!seat && n > 0 && n <= 12) {
    seat = { n, restrictions: [], tags: [], notes: [], swaps: {} };
    table.seats.push(seat);
    table.seats.sort((a, b) => a.n - b.n);
  }
  return seat;
}

function touch(table: Table, now: number) {
  table.touchedAt = now;
}

function summarizeLines(floor: Floor, lines: OrderLine[]): string {
  return lines
    .map((line) => `${line.seat ? `S${line.seat} ` : ""}${dishName(floor, line.dish)}`)
    .join(", ");
}

interface Applied {
  floor: Floor;
  effects: Effect[];
  /** One short line for the glasses footer: what just happened. */
  said: string;
}

/**
 * Apply one action. Unknown tables or dishes leave the floor unchanged and say why, so a misheard
 * voice command never silently does something else.
 */
export function apply(input: Floor, action: Action, now = input.now): Applied {
  const floor = clone(input);
  floor.now = now;
  const effects: Effect[] = [];
  let said = "";
  const tableId = "table" in action ? action.table : undefined;
  const table = tableId !== undefined ? tableById(floor, tableId) : undefined;
  // A message or inbox line only mentions a table; a kitchen FYI or a booking may name one that is not set yet.
  const contextOnly = action.type === "kitchen" || action.type === "arrive" || action.type === "message" || action.type === "inbox";
  if (tableId !== undefined && !contextOnly && !table) {
    return { floor: refresh(input, now), effects, said: `No table ${tableId}` };
  }

  switch (action.type) {
    case "seat": {
      const t = table!;
      t.state = "seated";
      t.seatedAt = now;
      t.touchedAt = now;
      t.orders = [];
      t.requests = [];
      t.party = action.party;
      t.seats = Array.from({ length: Math.max(1, action.guests) }, (_, index) => ({
        n: index + 1, restrictions: [], tags: [], notes: [], swaps: {},
      }));
      const booking = floor.reservations.find((item) => !item.arrived && item.table === t.id);
      if (booking) {
        booking.arrived = true;
        t.party = booking.name;
        for (const item of booking.restrictions) seatFor(t, item.seat ?? 1)?.restrictions.push({ allergen: item.allergen, severity: item.severity });
        for (const tag of booking.tags) seatFor(t, 1)?.tags.push(tag);
        for (const note of booking.notes) seatFor(t, 1)?.notes.push(note);
      }
      said = `T${t.label} seated, ${action.guests}`;
      break;
    }
    case "arrive": {
      const booking = floor.reservations.find((item) => item.id === action.reservation);
      if (!booking) return { floor: refresh(input, now), effects, said: "No such booking" };
      const target = tableById(floor, action.table ?? booking.table);
      if (!target) return { floor: refresh(input, now), effects, said: "Pick a table" };
      return apply(input, { type: "seat", table: target.id, guests: booking.guests, party: booking.name }, now);
    }
    case "order": {
      const t = table!;
      if (action.seat !== undefined && !t.seats.some((seat) => seat.n === action.seat)) {
        return { floor: refresh(input, now), effects, said: `No guest in seat ${action.seat}` };
      }
      const dish = dishById(floor, action.dish);
      if (!dish) return { floor: refresh(input, now), effects, said: `Not on the menu: ${action.dish}` };
      if (dish.out) return { floor: refresh(input, now), effects, said: `86: ${dish.short} is out` };
      const line: OrderLine = { id: nextId(floor, "o"), dish: dish.id, status: "draft", at: now };
      if (action.seat !== undefined) line.seat = action.seat;
      if (action.note) line.note = action.note;
      t.orders.push(line);
      touch(t, now);
      said = `T${t.label}: ${dish.short} added to draft`;
      break;
    }
    case "remove-draft": {
      const t = table!;
      const line = t.orders.find(line => line.id === action.line);
      if (!line || line.status !== "draft") return { floor: refresh(input, now), effects, said: "Only an unsent draft can be removed" };
      t.orders = t.orders.filter(line => line.id !== action.line);
      said = `T${t.label}: draft removed`;
      break;
    }
    case "fire": {
      const t = table!;
      const lines = t.orders.filter((line) => line.status === "draft" || line.status === "sent");
      const conflicts = lines.flatMap(line => {
        const seats = line.seat === undefined ? t.seats : t.seats.filter(seat => seat.n === line.seat);
        return seats.flatMap(seat => clashes(dishById(floor, line.dish), seat));
      });
      if (conflicts.length) return { floor: refresh(input, now), effects, said: `T${t.label}: ${conflicts.some(hit => hit.severity === "severe") ? "severe allergen conflict" : "recorded dietary restriction"}; ask kitchen before sending` };
      for (const line of lines) line.status = "firing";
      if (lines.length && (t.state === "seated" || t.state === "open")) t.state = "ordered";
      touch(t, now);
      if (lines.length) effects.push({ kind: "fire", table: t.id, text: `Fire T${t.label}: ${summarizeLines(floor, lines)}` });
      said = lines.length ? `Fired T${t.label}` : `T${t.label}: nothing to fire`;
      break;
    }
    case "up": {
      const t = table!;
      const lines = t.orders.filter((line) =>
        (line.status === "firing" || line.status === "sent") && (!action.dish || line.dish === action.dish));
      for (const line of lines) {
        line.status = "up";
        line.upAt = now;
      }
      said = lines.length ? `T${t.label} food up` : `T${t.label}: nothing cooking`;
      break;
    }
    case "serve": {
      const t = table!;
      const lines = t.orders.filter((line) => line.status === "up");
      const blocked = lines.some(line => t.seats.some(seat =>
        (line.seat === undefined || line.seat === seat.n) && clashes(dishById(floor, line.dish), seat).length > 0));
      if (blocked) return { floor: refresh(input, now), effects, said: `T${t.label}: dietary conflict; hold food and ask kitchen` };
      for (const line of lines) line.status = "served";
      if (lines.length && (t.state === "ordered" || t.state === "seated")) t.state = "eating";
      touch(t, now);
      said = lines.length ? `T${t.label} served` : `T${t.label}: nothing up`;
      break;
    }
    case "request": {
      const t = table!;
      if (!t.requests.some((item) => item.kind === action.kind)) {
        t.requests.push({ id: nextId(floor, "r"), kind: action.kind, at: now });
      }
      said = `T${t.label}: ${REQUEST_NAME[action.kind]}`;
      break;
    }
    case "done-request": {
      const t = table!;
      t.requests = action.kind ? t.requests.filter((item) => item.kind !== action.kind) : [];
      touch(t, now);
      said = `T${t.label} done`;
      break;
    }
    case "check": {
      const t = table!;
      t.state = "check";
      t.requests = t.requests.filter((item) => item.kind !== "check");
      touch(t, now);
      said = `T${t.label}: check dropped`;
      break;
    }
    case "paid": {
      const t = table!;
      t.state = "dirty";
      t.requests = [];
      touch(t, now);
      said = `T${t.label} paid`;
      break;
    }
    case "clear": {
      const t = table!;
      t.state = "open";
      t.seats = [];
      t.orders = [];
      t.requests = [];
      delete t.seatedAt;
      delete t.party;
      touch(t, now);
      said = `T${t.label} reset`;
      break;
    }
    case "restrict": {
      const t = table!;
      const seat = seatFor(t, action.seat);
      if (!seat) return { floor: refresh(input, now), effects, said: `No seat ${action.seat}` };
      seat.restrictions = seat.restrictions.filter((item) => item.allergen !== action.allergen);
      seat.restrictions.push({ allergen: action.allergen, severity: action.severity });
      touch(t, now);
      const where = floor.mode === "counter" ? `S${seat.n}` : `T${t.label} S${seat.n}`;
      effects.push({
        kind: "allergy", table: t.id, severe: action.severity === "severe",
        text: `${where}: ${ALLERGEN_NAME[action.allergen]}${action.severity === "severe" ? " (severe)" : ""}`,
      });
      said = `${where}: no ${ALLERGEN_NAME[action.allergen].toLowerCase()}`;
      break;
    }
    case "tag": {
      const t = table!;
      const seat = seatFor(t, action.seat);
      if (seat && !seat.tags.includes(action.tag)) seat.tags.push(action.tag);
      touch(t, now);
      said = `T${t.label}: ${action.tag}`;
      break;
    }
    case "note": {
      const text = action.text.trim();
      if (!text) return { floor: refresh(input, now), effects, said: "Nothing to note" };
      const t = table;
      const seat = t && action.seat !== undefined ? t.seats.find((item) => item.n === action.seat) : undefined;
      if (action.seat !== undefined && !seat) return { floor: refresh(input, now), effects, said: `No guest in seat ${action.seat}` };
      if (t) {
        seat?.notes.push(text);
        touch(t, now);
      }
      floor.notes.unshift({
        id: nextId(floor, "n"),
        at: now,
        text,
        ...(t ? { table: t.id } : {}),
        ...(t && action.seat !== undefined ? { seat: action.seat } : {}),
      });
      floor.notes = floor.notes.slice(0, NOTES_KEPT);
      const where = !t
        ? "Shift"
        : floor.mode === "counter"
          ? (action.seat !== undefined ? `S${action.seat}` : "Counter")
          : `T${t.label}${action.seat !== undefined && seat ? ` S${seat.n}` : ""}`;
      effects.push({ kind: "note", ...(t ? { table: t.id } : {}), text: `${where}: ${text}` });
      said = "Noted";
      break;
    }
    case "swap": {
      const t = table!;
      const to = dishById(floor, action.to);
      if (!to) return { floor: refresh(input, now), effects, said: `Not on the menu: ${action.to}` };
      if (floor.mode === "counter") {
        const seat = seatFor(t, action.seat);
        const course = floor.courses.find((item) => item.dish === action.from)
          ?? floor.courses.find((item) => seat?.swaps[item.id] === action.from);
        if (seat && course) seat.swaps[course.id] = to.id;
      } else {
        for (const line of t.orders) {
          if (line.dish === action.from && line.status !== "served" && (action.seat === undefined || line.seat === action.seat)) {
            line.dish = to.id;
          }
        }
      }
      touch(t, now);
      const where = floor.mode === "counter" ? `S${action.seat ?? ""}` : `T${t.label}${action.seat ? ` S${action.seat}` : ""}`;
      effects.push({ kind: "swap", table: t.id, severe: true, text: `${where}: ${dishName(floor, action.from)} > ${to.short}` });
      said = `Swapped to ${to.short}`;
      break;
    }
    case "out": {
      const dish = dishById(floor, action.dish);
      if (!dish) return { floor: refresh(input, now), effects, said: `Not on the menu: ${action.dish}` };
      dish.out = true;
      floor.kitchen.unshift({ at: now, text: `86 ${dish.short}` });
      floor.kitchen = floor.kitchen.slice(0, 12);
      effects.push({ kind: "out", text: `86 ${dish.short}` });
      said = `86 ${dish.short}`;
      break;
    }
    case "ack": {
      if (!floor.acked.includes(action.alert)) floor.acked.push(action.alert);
      said = "Got it";
      break;
    }
    case "seat-done": {
      const counter = floor.tables[0];
      const seat = counter?.seats.find((item) => item.n === action.seat);
      if (!seat) return { floor: refresh(input, now), effects, said: `No seat ${action.seat}` };
      seat.done = !seat.done;
      if (seat.done) seat.doneAt = now;
      else delete seat.doneAt;
      said = seat.done ? `S${seat.n} clear` : `S${seat.n} eating`;
      break;
    }
    case "next-course": {
      const counter = floor.tables[0];
      if (!counter || floor.course >= floor.courses.length - 1) {
        return { floor: refresh(input, now), effects, said: "Last course" };
      }
      floor.course += 1;
      floor.courseAt = now;
      for (const seat of counter.seats) {
        seat.done = false;
        delete seat.doneAt;
      }
      const course = floor.courses[floor.course]!;
      const swaps = counter.seats
        .filter((seat) => seat.swaps[course.id])
        .map((seat) => `S${seat.n} ${dishName(floor, seat.swaps[course.id])}`);
      effects.push({
        kind: "course",
        text: `Course ${floor.course + 1}/${floor.courses.length}: ${dishName(floor, course.dish)}${swaps.length ? ` · ${swaps.join(", ")}` : ""}`,
      });
      said = `Course ${floor.course + 1}: ${dishName(floor, course.dish)}`;
      break;
    }
    case "kitchen": {
      floor.kitchen.unshift({ at: now, text: action.text });
      floor.kitchen = floor.kitchen.slice(0, 12);
      said = action.text;
      break;
    }
    case "message": {
      const channel = channelById(floor, action.channel);
      if (!channel) return { floor: refresh(input, now), effects, said: `No team chat "${action.channel}"` };
      const text = action.text.trim();
      if (!text) return { floor: refresh(input, now), effects, said: "Nothing to send" };
      const id = nextId(floor, "m");
      const message: TeamMessage = {
        id,
        channel: channel.id,
        dir: "out",
        text,
        at: now,
        status: "pending",
        ...(action.table ? { table: action.table } : {}),
        ...(action.seat !== undefined ? { seat: action.seat } : {}),
      };
      floor.messages.unshift(message);
      floor.messages = floor.messages.slice(0, MESSAGES_KEPT);
      effects.push({ kind: "message", channel: channel.id, id, text, ...(action.table ? { table: action.table } : {}) });
      said = `To ${channel.name}`;
      break;
    }
    case "inbox": {
      const channel = channelById(floor, action.channel);
      if (!channel) return { floor: refresh(input, now), effects, said: `No team chat "${action.channel}"` };
      const text = action.text.trim();
      if (!text) return { floor: refresh(input, now), effects, said: "" };
      floor.messages.unshift({
        id: nextId(floor, "m"),
        channel: channel.id,
        dir: "in",
        text,
        at: now,
        read: false,
        ...(action.from ? { from: action.from } : {}),
        ...(action.table ? { table: action.table } : {}),
        ...(action.seat !== undefined ? { seat: action.seat } : {}),
      });
      floor.messages = floor.messages.slice(0, MESSAGES_KEPT);
      said = `${channel.name}: ${text}`;
      break;
    }
    case "message-status": {
      const message = floor.messages.find((item) => item.id === action.id && item.dir === "out");
      if (!message) return { floor: refresh(input, now), effects, said: "" };
      // Delivery only moves forward: pending < failed < sent < seen (a retry may turn failed into sent).
      const rank = { pending: 0, failed: 1, sent: 2, seen: 3 } as const;
      if (rank[action.status] > rank[message.status ?? "pending"]) message.status = action.status;
      const channel = channelById(floor, message.channel);
      said = message.status === "seen" ? `${channel?.name ?? message.channel}: seen` : message.status === "failed" ? "Not sent" : "";
      break;
    }
    case "resolve-message": {
      const message = floor.messages.find((item) => item.id === action.id && item.dir === "out");
      if (!message) return { floor: refresh(input, now), effects, said: "No outgoing request to complete" };
      message.resolved = true;
      said = "Request marked complete by staff";
      break;
    }
    case "read": {
      for (const message of floor.messages) {
        if (message.dir !== "in" || message.read) continue;
        if (action.id && message.id !== action.id) continue;
        if (action.channel && message.channel !== action.channel) continue;
        message.read = true;
      }
      break;
    }
  }
  return { floor: refresh(floor, now), effects, said };
}

/** What a tap on an alert does: the one obvious next step. */
export function primaryAction(alert: Alert, floor: Floor): Action {
  const table = alert.table ?? "";
  switch (alert.kind) {
    case "allergy":
      // Seeing a menu alternative is not kitchen approval. Acknowledge the warning
      // without changing food or emitting a kitchen instruction. Send/serve guards
      // still inspect the underlying restrictions after acknowledgement.
      return { type: "ack", alert: alert.id };
    case "food-up":
      return { type: "serve", table };
    case "request": {
      const t = tableById(floor, table);
      const kind = t?.requests.find((item) => `req:${table}:${item.id}` === alert.id)?.kind;
      if (kind === "check") return { type: "check", table };
      return { type: "done-request", table, ...(kind ? { kind } : {}) };
    }
    case "check-in":
      return floor.mode === "counter" ? { type: "ack", alert: alert.id } : { type: "done-request", table };
    case "arriving": {
      const booking = floor.reservations.find((item) => `arriving:${item.id}` === alert.id);
      return booking ? { type: "arrive", reservation: booking.id } : { type: "ack", alert: alert.id };
    }
    case "course-clear":
      return { type: "next-course" };
    case "message":
      return { type: "read", id: alert.id.replace(/^msg:/, "") };
    default:
      return { type: "ack", alert: alert.id };
  }
}

/** Glasses wording of `primaryAction`: one or two words beside the tap icon. */
export function primaryVerb(alert: Alert): string {
  switch (alert.kind) {
    case "allergy": return "Acknowledge";
    case "food-up": return "Served";
    case "request": return alert.text === "Check" ? "Drop check" : "Done";
    case "check-in": return "Visited";
    case "arriving": return "Seat them";
    case "course-clear": return "Next course";
    case "message": return "Seen";
    default: return "Got it";
  }
}

/** Which allergens a table cannot have, merged across seats, most severe first. For the table's badge. */
export function tableAllergens(table: Table): { allergen: AllergenId; severe: boolean }[] {
  const seen = new Map<AllergenId, boolean>();
  for (const seat of table.seats) {
    for (const item of serious(seat.restrictions)) {
      seen.set(item.allergen, (seen.get(item.allergen) ?? false) || item.severity === "severe");
    }
  }
  return [...seen].map(([allergen, severe]) => ({ allergen, severe })).sort((a, b) => Number(b.severe) - Number(a.severe));
}

/** Minutes since a timestamp, never negative. */
export function minutesSince(at: number | undefined, now: number): number {
  return at === undefined ? 0 : Math.max(0, Math.floor((now - at) / MIN));
}
