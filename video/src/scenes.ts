import type { Action, MessageStatus } from "../../shared/contract";
import type { Input } from "../../apps/glasses/src/events";

export type Room = "counter" | "diner" | "hotel";
export type Ring = Extract<Input, {kind: "up" | "down" | "tap" | "double" | "hold"}>;

type VoiceNote = { type: "note"; table: string; seat: number; text: string };
type VoiceMessage = { type: "message"; channel: string; text: string; table?: string; seat?: number };
type Cue =
  | { kind: "ring"; input: Ring }
  | { kind: "voice"; text: string; expected: VoiceNote | VoiceMessage }
  | { kind: "floor"; action: Action }
  | { kind: "status"; channel: string; status: MessageStatus }
  | { kind: "go"; room: Room }
  | { kind: "clock"; ms: number }
  | { kind: "select"; target: { screen: string; table?: string; seat?: number; title?: string } }
  | { kind: "card"; title: string; section: "Glossary" }
  | { kind: "handover" };

export type Beat = Cue & { at: number }; // milliseconds into the shot
export type Scene = {
  id: string;
  chapter: string;
  title: string;
  narration: string;
  // Optional pronunciation override for speech; the subtitle uses narration as written.
  speech?: string;
  caption: string;
  minimum: number; // seconds; also held long enough for narration and its padding
  panel?: "counter" | "course" | "guest" | "allergy" | "note" | "chat" | "coach" | "diner";
  channel?: string;
  card?: "title" | "end";
  fallback?: string;
  beats?: Beat[];
};

const ring = (at: number, kind: Exclude<Ring["kind"], "hold">): Beat => ({ at, kind: "ring", input: { kind } });
const floor = (at: number, action: Action): Beat => ({ at, kind: "floor", action });
const status = (at: number, channel: string, status: MessageStatus): Beat => ({ at, kind: "status", channel, status });

export const scenes: Scene[] = [
  {
    id: "title", chapter: "Omotenashi", title: "Hospitality, heads-up, on Even G2",
    narration: "Omotenashi. Hospitality, heads up, on Even G2.",
    speech: "Oh moh teh nah shee. Hospitality, heads up, on Even G Two.",
    caption: "A shift in the glasses, from the counter to the floor.",
    minimum: 5, card: "title",
  },
  {
    id: "counter", chapter: "01 / The counter", title: "Read the counter at a glance",
    narration: "At the sushi counter, the chef can see who's still eating, what comes next, and how long this course has been out.",
    caption: "One glance: eight seats, course progress, and time at the counter.",
    minimum: 9, panel: "counter",
    beats: [{ at: 0, kind: "go", room: "counter" }, { at: 5500, kind: "clock", ms: 60_000 }],
  },
  {
    id: "course", chapter: "01 / The counter", title: "Introduce the next bite",
    narration: "Golden-eye snapper from Chiba. Torch the skin, then serve it with yuzu salt. The chef has the origin, prep, and words to say.",
    caption: "The course card shows origin, prep, and the line to say.",
    minimum: 9, panel: "course",
    beats: [ring(750, "tap")],
  },
  {
    id: "guest", chapter: "01 / The counter", title: "Remember the small things",
    narration: "A swipe with the ring brings another guest into focus. This guest is left-handed, likes less rice, and is celebrating an anniversary.",
    caption: "Left-handed. Less rice. An anniversary worth remembering.",
    minimum: 10, panel: "guest",
    beats: [ring(500, "double"), { at: 1250, kind: "select", target: { screen: "guest", seat: 2 } }, ring(2000, "tap")],
  },
  {
    id: "counter-allergy", chapter: "01 / The counter", title: "Catch the shellfish clash",
    narration: "Scallop is next. Seat three has a severe shellfish allergy, so the display interrupts. The practice menu suggests amberjack. The chef taps to record the swap.",
    caption: "Seat 3 · Severe shellfish allergy · Practice menu swap: amberjack.",
    minimum: 11, panel: "allergy",
    beats: [
      floor(750, { type: "restrict", table: "counter", seat: 3, allergen: "shellfish", severity: "severe" }),
      ring(8250, "tap"),
    ],
  },
  {
    id: "note", chapter: "01 / The counter", title: "Leave a note by voice",
    narration: "Note seat three prefers less rice. There are three seconds to say cancel. If nobody cancels, the note is saved for that seat.",
    caption: "Speak a note. The glasses wait three seconds before saving it.",
    minimum: 10, panel: "note",
    beats: [
      ring(0, "double"),
      { at: 1750, kind: "voice", text: "note seat 3 prefers less rice",
        expected: { type: "note", table: "counter", seat: 3, text: "prefers less rice" } },
    ],
  },
  {
    id: "kitchen", chapter: "01 / The counter", title: "Talk to the back kitchen",
    narration: "Tell the back two more uni for seat five. The chef sees the kitchen mark it seen, then gets a reply.",
    speech: "Tell the back two more oo nee for seat five. The chef sees the kitchen mark it seen, then gets a reply.",
    caption: "A voice request, a Seen receipt, and a reply from the kitchen.",
    minimum: 12, panel: "chat", channel: "kitchen",
    beats: [
      { at: 3250, kind: "voice", text: "tell the back two more uni for seat 5",
        expected: { type: "message", channel: "kitchen", text: "2 more uni for seat 5", table: "counter", seat: 5 } },
      status(7000, "kitchen", "sent"),
      { at: 7500, kind: "select", target: { screen: "messages" } }, ring(8000, "tap"),
      status(8250, "kitchen", "seen"),
      floor(9250, { type: "inbox", channel: "kitchen", from: "Ken · Kitchen", text: "On it. Two more uni for seat 5." }),
    ],
  },
  {
    id: "coach", chapter: "02 / Training", title: "Learn before a live shift",
    narration: "New to the counter? Coach shows how to serve a piece and what to say. Look up aburi, a quick sear, in the glossary.",
    speech: "New to the counter? Coach shows how to serve a piece and what to say. Look up ah boo ree, a quick sear, in the glossary.",
    caption: "Practice the service and get to know the menu language.",
    minimum: 12, panel: "coach",
    beats: [
      ring(0, "double"), { at: 500, kind: "select", target: { screen: "coach" } }, ring(1000, "tap"),
      { at: 1500, kind: "select", target: { screen: "coach-card", title: "Omakase steps" } }, ring(2000, "tap"),
      ring(2250, "down"), ring(2500, "down"),
      ring(6500, "double"), { at: 7000, kind: "select", target: { screen: "coach-card", title: "Glossary" } },
      ring(7500, "tap"), { at: 8000, kind: "card", section: "Glossary", title: "Aburi" },
    ],
  },
  {
    id: "diner", chapter: "03 / The floor", title: "Keep table service on track",
    narration: "On the diner floor, a chowder order clashes with a guest's shellfish allergy. The server can record the swap, then check what's next at table four.",
    caption: "Catch the allergy, then get back to the steps of service.",
    minimum: 13, panel: "diner",
    beats: [
      { at: 0, kind: "go", room: "diner" },
      floor(1750, { type: "order", table: "4", seat: 2, dish: "chowder" }),
      ring(7000, "tap"),
      { at: 8000, kind: "select", target: { screen: "table", table: "4" } }, ring(8500, "tap"),
    ],
  },
  {
    id: "hotel", chapter: "04 / The team", title: "Reach housekeeping",
    narration: "Message housekeeping. Room four twelve needs towels. The same flow works for another team, without pulling out a phone.",
    caption: "Each team has its own chat. This request goes to Housekeeping.",
    minimum: 11, panel: "chat", channel: "housekeeping",
    // A practice floor with a hotel's team chats (shared HOTEL_CHANNELS); the app has no hotel screens.
    fallback: "Hotel team chats, practice floor",
    beats: [
      { at: 0, kind: "go", room: "hotel" },
      { at: 3250, kind: "voice", text: "message housekeeping room 412 needs towels",
        expected: { type: "message", channel: "housekeeping", text: "room 412 needs towels" } },
      status(7000, "housekeeping", "sent"),
      { at: 7500, kind: "select", target: { screen: "messages" } }, ring(8000, "tap"),
      status(8250, "housekeeping", "seen"),
      floor(9000, { type: "inbox", channel: "housekeeping", from: "Housekeeping", text: "On it. Towels are on the way." }),
    ],
  },
  {
    id: "handover", chapter: "04 / The team", title: "Hand over the shift",
    narration: "Back at the counter, one tap sends the manager a handover: the course, the allergy swap, the note on seat three, and anything still open.",
    caption: "The next shift starts with the details that matter.",
    minimum: 10, panel: "chat", channel: "manager",
    beats: [
      // The counter is still where the Coach scene left it (glossary card): two steps back to the list.
      { at: 0, kind: "go", room: "counter" },
      ring(250, "double"), ring(500, "double"), { at: 1000, kind: "select", target: { screen: "notes" } }, ring(1500, "tap"),
      { at: 2750, kind: "handover" },
      status(4250, "manager", "sent"), status(5750, "manager", "seen"),
    ],
  },
  {
    id: "close", chapter: "Omotenashi", title: "Every guest, every course, every allergy. Heads up.",
    narration: "Every guest, every course, every allergy. Heads up.",
    caption: "Install on G2",
    minimum: 7, card: "end",
  },
];

// Scene cuts, not separately staged footage. Both edits use the same frames and audio.
export const teaser = ["title", "counter-allergy", "kitchen", "close"];
export const poster = { scene: "counter", at: 2000 };
