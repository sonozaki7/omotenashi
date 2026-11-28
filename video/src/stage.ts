import type { Action, Floor, TeamMessage } from "../../shared/contract";
import { apply, dishById, refresh } from "../../shared/engine";
import { handoverText } from "../../shared/handover";
import { COACH_SECTIONS, DINER_STEPS, dinerStep } from "../../shared/coach";
import * as sample from "../../shared/sample";
import { H, W, hudFor } from "../../apps/glasses/src/hud";
import * as model from "../../apps/glasses/src/model";
import { GREEN, paintHud } from "../../apps/glasses/src/paint";
import { scenes, type Beat, type Room, type Scene } from "./scenes";

const EPOCH = Date.UTC(2026, 10, 28, 11, 30);
const HOLD_MS = 1750;
const TRANSCRIPT_MS = 4000;
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const stage = get("stage");
const lens = document.querySelector<HTMLCanvasElement>("canvas")!;
const ctx = lens.getContext("2d")!;
lens.width = W * 2;
lens.height = H * 2;
ctx.scale(2, 2);
function fit() {
  stage.style.setProperty("--stage-scale", String(Math.min(innerWidth / 1920, innerHeight / 1080)));
}
fit();
addEventListener("resize", fit);

let state: model.State;
let room: Room;
let scene: Scene;
let activeIndex = -1;
let clockOffset = 0;
let stepIndex = 0;
let lastAt = -1;
let now = EPOCH;
let previous = "";
let gesture: { text: string; until: number } | undefined;
let spoken: { text: string; until: number } | undefined;
const rooms = new Map<Room, model.State>();
const voiceRoutes: Record<string, string> = {};
const keyMoments = new Set<string>();
let usesHotelFallback = false;
const trace: Record<string, string[]> = {};
const roomName = { counter: "Omakase counter", diner: "Diner floor", hotel: "Hotel team" };

function practiceRoom(next: Room): Floor {
  if (next === "counter") {
    const floor = sample.counterFloor(now);
    const seats = floor.tables[0]!.seats;
    // Make the shellfish disclosure a distinct input in its own scene.
    const seat = seats.find((item) => item.n === 3)!;
    seat.restrictions = seat.restrictions.filter((item) => item.allergen !== "shellfish");
    // The one guest in the film who has all three preferences is fictional.
    const guest = seats.find((item) => item.n === 2)!;
    guest.hand = "left";
    guest.tags = [...guest.tags, "anniversary"];
    return floor;
  }
  if (next === "hotel") {
    const hotelFloor = (sample as typeof sample & { hotelFloor?: (t: number) => Floor }).hotelFloor;
    if (hotelFloor) return hotelFloor(now);
    // One local practice channel, without inventing a Hotel product screen.
    usesHotelFallback = true;
    const base = sample.dinerFloor(now);
    return {
      ...base, tables: [], menu: [], reservations: [],
      venue: { name: "Hotel practice", kind: "Hotel", section: "Guest services" },
      channels: [{ id: "housekeeping", name: "Housekeeping", icon: "door", quick: ["On it", "Done"] }],
    };
  }
  return sample.dinerFloor(now);
}

function go(next: Room) {
  if (state) rooms.set(room, state);
  room = next;
  const prior = rooms.get(room);
  if (prior) {
    state = model.floorChanged(prior, refresh(prior.floor, now));
  } else {
    const floor = refresh(practiceRoom(room), now);
    const ui = model.initialUi(floor.mode, "sample");
    state = { floor, ui };
  }
}

function receive(action: Action) {
  state = model.floorChanged(state, apply(state.floor, action, now).floor);
}

function run(step: model.Step) {
  state = step.state;
  for (const command of step.commands) {
    // 'act' already updated the floor in the real model. This stage never
    // performs the external effects (mic, Telegram, radio, network).
    if (command.kind === "mode") go(command.mode === "counter" ? "counter" : "diner");
    // Same handover command as the glasses shell, but only local practice delivery.
    if (command.kind === "handover") receive({ type: "message", channel: "manager", text: handoverText(state.floor) });
  }
}

function voice(beat: Extract<Beat, { kind: "voice" }>) {
  spoken = { text: beat.text, until: now + TRANSCRIPT_MS };
  const previous = state;
  run(model.ambient(state, beat.text, now));
  const action = state.ui.pending?.action;
  const expected = beat.expected;
  if (!action || action.type !== expected.type
      || action.text.toLowerCase() !== expected.text
      || (action.type === "note" && (action.seat !== expected.seat || action.table !== expected.table))
      || (action.type === "message" && (expected.type !== "message" || action.channel !== expected.channel || action.table !== expected.table || action.seat !== expected.seat))) {
    throw new Error(`Voice cue did not open the expected confirmation: ${beat.text}`);
  }
  // Exercise failure paths without changing the filmed floor.
  const ignored = model.ambient(previous, "the weather is nice tonight", now);
  const cancelled = model.ambient(state, "cancel", now + model.CONFIRM_MS - 1);
  const after = model.tickUi(cancelled.state, now + model.CONFIRM_MS + 1);
  if (ignored.state !== previous || cancelled.state.ui.pending || after.state.floor !== previous.floor || after.commands.length) {
    throw new Error(`Ignored speech or cancellation changed the floor: ${scene.id}`);
  }
  voiceRoutes[scene.id] = "App accepted phrase; cancel before expiry and unrelated speech left the floor unchanged";
}

function swipeTo(from: number, to: number) {
  if (to < 0) throw new Error(`No matching ring target in ${scene.id}/${state.ui.screen}`);
  if (to === from) return;
  const kind = to > from ? "down" : "up";
  for (let i = 0; i < Math.abs(to - from); i++) run(model.handle(state, { kind }, now));
  gesture = { text: kind === "down" ? "Swipe down" : "Swipe up", until: now + HOLD_MS };
}

function input(beat: Beat) {
  switch (beat.kind) {
    case "go": go(beat.room); break;
    case "clock": clockOffset += beat.ms; now += beat.ms; break;
    case "ring": {
      const labels = { up: "Swipe up", down: "Swipe down", tap: "Tap", double: "Double tap", hold: "Hold" };
      gesture = { text: labels[beat.input.kind], until: now + HOLD_MS };
      run(model.handle(state, beat.input, now));
      break;
    }
    case "voice": voice(beat); break;
    case "floor": receive(beat.action); break;
    case "status": {
      const message = state.floor.messages.find((item) => item.dir === "out" && item.channel === beat.channel);
      if (!message) throw new Error(`No practice message for ${beat.channel} at ${scene.id}/${beat.at}`);
      receive({ type: "message-status", id: message.id, status: beat.status });
      if (state.floor.messages.find((item) => item.id === message.id)?.status !== beat.status) {
        throw new Error(`Practice delivery did not become ${beat.status} in ${scene.id}`);
      }
      break;
    }
    case "select": {
      const { screen, table, seat, title } = beat.target;
      const index = model.entries(state).findIndex((entry) =>
        entry.open?.screen === screen && (!table || entry.open.table === table)
        && (!seat || entry.open.seat === seat) && (!title || entry.label === title));
      swipeTo(state.ui.cursor, index);
      break;
    }
    case "card": {
      const section = COACH_SECTIONS[state.ui.section ?? 0];
      if (state.ui.screen !== "coach-card" || section?.title !== beat.section) {
        throw new Error(`Expected Coach's ${beat.section} section`);
      }
      swipeTo(state.ui.index ?? 0, section.cards.findIndex((item) => item.title === beat.title));
      break;
    }
    case "handover": {
      const target = model.entries(state).findIndex((entry) => entry.command?.kind === "handover");
      swipeTo(state.ui.cursor, target);
      gesture = { text: "Tap", until: now + HOLD_MS };
      run(model.handle(state, { kind: "tap" }, now));
      if (!state.floor.messages.some((item) => item.channel === "manager" && item.dir === "out")) {
        throw new Error("Handover did not reach the practice chat");
      }
      break;
    }
  }
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = "", cls = "") {
  const node = document.createElement(tag);
  node.textContent = text;
  if (cls) node.className = cls;
  return node;
}

function context(label: string, ...copy: string[]) {
  const section = el("section", "", "context-item");
  section.append(el("p", label, "eyebrow"), ...copy.map((line) => el("p", line, "copy")));
  return section;
}

const receipts = { pending: "Pending", sent: "Sent", seen: "Seen", failed: "Not sent" };
function bubble(message: TeamMessage) {
  const node = el("div", "", `bubble ${message.dir}`);
  node.append(
    el("p", message.dir === "in" ? message.from ?? "Team" : "From the glasses", "status"),
    el("p", message.text, message.text.includes("\n") ? "copy handover" : "copy")
  );
  if (message.dir === "out") node.append(el("p", receipts[message.status ?? "pending"], "receipt"));
  return node;
}

function board() {
  const aside = get("board");
  const { floor, ui } = state;
  const table = floor.tables[0];
  const course = dishById(floor, floor.courses[floor.course]?.dish);
  const seat = table?.seats.find((item) => item.n === ui.seat);
  const channel = floor.channels.find((item) => item.id === scene.channel);
  const intro = (section: string, title: string) => aside.append(el("p", section, "eyebrow"), el("h2", title));
  aside.replaceChildren();
  switch (scene.panel) {
    case "counter":
      intro("Practice service", roomName[room]);
      aside.append(context("In progress", `Course ${floor.course + 1} of ${floor.courses.length}`, `${table?.seats.filter((item) => item.done).length ?? 0} of ${table?.seats.length ?? 0} seats clear`));
      if (floor.courseAt !== undefined) aside.append(context("Pacing", `Course out ${Math.floor((floor.now - floor.courseAt) / 60_000)} min`));
      break;
    case "course":
      intro("Practice menu", course?.name ?? "Current course");
      if (course?.origin) aside.append(context("Origin", course.origin));
      if (course?.prep) aside.append(context("Prep", course.prep));
      aside.append(context("Say it to the guest", course?.say ?? "Check the course notes."));
      break;
    case "guest":
      intro("Selected guest", seat?.name ?? "Guest");
      if (seat) aside.append(context(`Seat ${seat.n}`, ...(seat.hand === "left" ? ["Left-handed"] : []), ...(seat.prefs ?? []),
        ...(seat.tags.includes("anniversary") ? ["Anniversary"] : [])));
      else aside.append(context("R1 ring", "Swipe to the guest, then tap."));
      if (seat?.hand === "left" && seat.prefs?.includes("Less rice") && seat.tags.includes("anniversary")) keyMoments.add("guest preferences");
      break;
    case "allergy": {
      intro("Practice safety check", "Seat 3");
      const alert = floor.alerts.find((item) => item.priority === 4 && item.seat === 3);
      const swap = dishById(floor, alert?.swapTo ?? table?.seats[2]?.swaps[floor.courses[floor.course + 1]?.id ?? ""]);
      if (swap) {
        aside.append(context(alert ? "Menu suggests" : "Swap recorded", `${swap.short} · amberjack`));
        if (!alert && swap.id === "kanpachi") keyMoments.add("counter swap recorded");
      }
      else aside.append(context("Up next", "Check the next course against seat restrictions."));
      aside.append(el("p", "In service, confirm ingredients and separate preparation with the kitchen.", "legend"));
      break;
    }
    case "note": {
      intro("Guest preference", "Seat 3");
      const note = floor.notes.find((item) => item.table === "counter" && item.seat === 3);
      if (note) keyMoments.add("note saved to seat 3");
      aside.append(note ? context("Saved to this guest", note.text)
        : context("Voice note", "A note can be cancelled before the countdown ends."));
      break;
    }
    case "chat": {
      intro("Team chat · Practice", channel?.name ?? "Team");
      const messages = floor.messages.filter((item) => item.channel === scene.channel);
      // Show the current exchange, never a retyped or shortened message.
      const out = messages.find((item) => item.dir === "out");
      const response = messages.find((item) => item.dir === "in" && (!out || item.at >= out.at));
      const chat = el("div", "", "chat");
      if (out) chat.append(bubble(out));
      if (response) chat.append(bubble(response));
      aside.append(out || response ? chat : el("p", "Waiting for the first message.", "copy"));
      aside.append(el("p", "Simulated Telegram chat and receipts", "legend"));
      if (out) keyMoments.add(`${scene.id}: ${out.status}`);
      if (response) keyMoments.add(`${scene.id}: reply`);
      break;
    }
    case "coach": {
      intro("Practice · Coach", "Before service");
      const card = ui.screen === "coach-card" ? COACH_SECTIONS[ui.section ?? 0]?.cards[ui.index ?? 0] : undefined;
      aside.append(card ? context(card.title, card.what) : context("Learn the basics", "Steps, etiquette, a glossary, and phrases."));
      if (card?.title === "Aburi" || card?.title === "Serve nigiri") keyMoments.add(`coach: ${card.title}`);
      break;
    }
    case "diner": {
      intro("Practice floor", "Table 4");
      const swap = dishById(floor, floor.alerts.find((item) => item.priority === 4 && item.table === "4")?.swapTo);
      const current = floor.tables.find((item) => item.id === "4");
      const step = ui.screen === "table" && current ? DINER_STEPS[dinerStep(current)] : undefined;
      aside.append(swap ? context("Menu suggests", swap.name) : step ? context(step.title, step.what)
        : context("Steps of service", "Check the alert, then open the table to see the next actions."));
      if (current?.orders.some((item) => item.seat === 2 && item.dish === "tomato-soup")) keyMoments.add("diner swap recorded");
      break;
    }
  }
  if (scene.fallback && usesHotelFallback) aside.append(el("p", `Preview · ${scene.fallback}`, "legend"));
}

function renderCard() {
  const card = get("card");
  card.className = scene.card ?? "";
  const end = scene.card === "end";
  get("card-kicker").textContent = end ? "Omotenashi / Even G2" : "A hospitality app for Even G2";
  get("card-title").textContent = end ? scene.title : "Omotenashi";
  get("card-sub").textContent = end ? "" : "Hospitality, heads-up, on Even G2.";
  const link = get("card-link");
  link.replaceChildren(...(end
    ? [el("span", "Install on G2", "install"), el("span", "omotenashi.qolso.com")]
    : [el("span", "The counter"), el("span", "·"), el("span", "The floor"), el("span", "·"), el("span", "The team")]));
}

function frame(index: number, at: number, start: number) {
  if (index !== activeIndex) {
    if (index !== activeIndex + 1 || !scenes[index]) throw new Error(`Scenes must render in order: index ${index}`);
    activeIndex = index;
    scene = scenes[index]!;
    stepIndex = 0;
    lastAt = -1;
    gesture = spoken = undefined;
    get("chapter").textContent = scene.chapter;
    get("title").textContent = scene.title;
    get("caption").textContent = scene.card === "end" ? "Hospitality, heads-up, on Even G2." : scene.caption;
    get("count").textContent = `${String(index + 1).padStart(2, "0")} / ${scenes.length}`;
    get("edit-progress").replaceChildren(...scenes.map((_, i) => el("span", "", i === index ? "current" : "")));
    get("feature").hidden = Boolean(scene.card);
    get("card").hidden = !scene.card;
    if (scene.card) renderCard();
  }
  if (scene.card) return at === 0;
  if (at < lastAt) throw new Error("The stage clock cannot run backward");
  lastAt = at;
  now = EPOCH + start + at + clockOffset;
  for (const beats = scene.beats ?? []; stepIndex < beats.length && beats[stepIndex]!.at <= at; stepIndex++) {
    input(beats[stepIndex]!);
  }
  if (state.floor.now !== now) state = model.floorChanged(state, refresh(state.floor, now));
  run(model.tickUi(state, now));
  const screens = trace[scene.id] ??= [];
  if (!screens.includes(state.ui.screen)) screens.push(state.ui.screen);
  const hud = hudFor(state, now);
  const activeGesture = gesture && now < gesture.until ? `R1 ring · ${gesture.text}` : "";
  const activeSpeech = spoken && now < spoken.until ? `Heard · “${spoken.text}”` : "";
  for (const [id, str] of [["gesture", activeGesture], ["heard", activeSpeech]] as const) {
    const target = get(id);
    target.hidden = !str;
    target.textContent = str;
  }
  board();
  const key = JSON.stringify([index, hud, activeGesture, activeSpeech, get("board").textContent]);
  if (key === previous) return false;
  previous = key;
  paintHud(ctx, hud, GREEN);
  return true;
}

Object.assign(window, { film: { frame, evidence: () => ({ trace, voiceRoutes, keyMoments: [...keyMoments], usesHotelFallback }) } });
