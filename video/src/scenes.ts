import type { Action, MessageStatus } from "../../shared/contract";
import type { Input } from "../../apps/glasses/src/events";

export type Room = "counter" | "diner" | "hotel" | "regular" | "walk-in";
export type Ring = Extract<Input, { kind: "up" | "down" | "tap" | "double" | "hold" }>;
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
export type Beat = Cue & { at: number };
export type Scene = {
  id: string; chapter: string; title: string; narration: string; speech?: string;
  caption: string; minimum: number;
  panel?: "counter" | "course" | "guest" | "allergy" | "note" | "chat" | "coach" | "diner" | "orientation" | "sources" | "service" | "order" | "variation";
  channel?: string; card?: "title" | "end"; fallback?: string; beats?: Beat[];
};
const ring = (at: number, kind: Exclude<Ring["kind"], "hold">): Beat => ({ at, kind: "ring", input: { kind } });
const floor = (at: number, action: Action): Beat => ({ at, kind: "floor", action });
const status = (at: number, channel: string, status: MessageStatus): Beat => ({ at, kind: "status", channel, status });

// Fictional demonstration only: no live booking, menu, or messaging connections.
export const scenes: Scene[] = [
  {
    id: "title", chapter: "Harbor Table / Yokohama", title: "Aya's first shift",
    narration: "At the fictional Harbor Table bistro in Yokohama, Aya is starting her first shift. Floor lead Mei is helping her look after table four.",
    caption: "Aya · new waiter   |   Mei · floor lead   |   Ken · kitchen",
    minimum: 12, panel: "orientation", fallback: "Fictional bistro · simulated training scenario",
    beats: [{ at: 0, kind: "go", room: "diner" }],
  },
  {
    id: "sources", chapter: "01 / Get oriented", title: "Start with the right context",
    narration: "This practice uses a normalized TableCheck booking snapshot. The host confirms who actually sits where. A Notion venue guide supplies the menu and service steps. Everything here is simulated, with no live connections.",
    caption: "Booking snapshot → host confirms seats   |   Venue guide → menu and service steps",
    minimum: 17, panel: "sources", fallback: "Simulated TableCheck snapshot and Notion venue guide · no live connections",
  },
  {
    id: "table", chapter: "01 / Get oriented", title: "Meet table four",
    narration: "Table four is seated. Dana Rivera is in seat two and has reported a shellfish restriction. Her dressing preference is not yet known. Aya checks the table before taking an order.",
    caption: "Table 4 · Dana, seat 2 · shellfish restriction reported · preference unknown",
    minimum: 14, panel: "service",
    beats: [{ at: 500, kind: "select", target: { screen: "table", table: "4" } }, ring(1000, "tap")],
  },
  {
    id: "coach", chapter: "02 / Learn on shift", title: "A little help with the menu",
    narration: "Aya opens a short menu and Coach card to review the dishes and service steps. The guide supports her training; the kitchen still checks dietary questions.",
    caption: "Menu and Coach · useful guidance, not dietary clearance",
    minimum: 12, panel: "coach",
    beats: [{ at: 500, kind: "select", target: { screen: "coach" } }, ring(1000, "tap"), { at: 2000, kind: "select", target: { screen: "coach-card" } }, ring(2500, "tap")],
  },
  {
    id: "note", chapter: "02 / Learn on shift", title: "Record what Dana tells Aya",
    narration: "Dana asks for dressing on the side. Aya says, note table four seat two prefers dressing on the side. The note is previewed, then saved to Dana's guest card.",
    caption: "From unknown to guest-reported: dressing on the side",
    minimum: 14, panel: "note",
    beats: [
      { at: 3000, kind: "voice", text: "note table 4 seat 2 prefers dressing on the side", expected: { type: "note", table: "4", seat: 2, text: "prefers dressing on the side" } },
      { at: 8500, kind: "select", target: { screen: "guest", table: "4", seat: 2 } }, ring(9000, "tap"),
    ],
  },
  {
    id: "kitchen", chapter: "03 / Ask the team", title: "Ask a specific question",
    narration: "Dana asks about dairy in the tomato soup. Aya says, tell the kitchen table four seat two asks about dairy in tomato soup. The simulated message identifies the guest and the question.",
    caption: "Kitchen request · Table 4, seat 2 · dairy in tomato soup",
    minimum: 14, panel: "chat", channel: "kitchen",
    beats: [
      { at: 2500, kind: "voice", text: "tell the kitchen table 4 seat 2 asks about dairy in tomato soup", expected: { type: "message", channel: "kitchen", text: "Table 4 seat 2 asks about dairy in tomato soup", table: "4", seat: 2 } },
      status(8500, "kitchen", "sent"), status(10500, "kitchen", "seen"),
    ],
  },
  {
    id: "reply", chapter: "03 / Ask the team", title: "Seen is not an answer",
    narration: "Seen means the kitchen acknowledged the message, not that the soup is safe. Ken replies that the stock is vegetable, but he still needs to check the garnish and preparation. The question remains open.",
    caption: "Ken: checking garnish and preparation · dietary answer still pending",
    minimum: 14, panel: "chat", channel: "kitchen",
    beats: [floor(3500, { type: "inbox", channel: "kitchen", from: "Ken · Kitchen", table: "4", seat: 2, text: "Tomato soup uses vegetable stock. I will check the garnish and prep before confirming." }), { at: 7000, kind: "select", target: { screen: "messages" } }, ring(7500, "tap"), { at: 8500, kind: "select", target: { screen: "replies", title: "Tomato soup uses vegetable stock" } }, ring(9000, "tap")],
  },
  {
    id: "draft", chapter: "04 / Place an order", title: "Draft first, send deliberately",
    narration: "For seat one, Aya adds salmon to the order. It is a draft: nothing goes to the kitchen yet. Dana's dietary question is separate and still unresolved.",
    caption: "Table 4 · seat 1 · salmon in draft · no kitchen ticket yet",
    minimum: 12, panel: "order",
    beats: [floor(3000, { type: "order", table: "4", seat: 1, dish: "salmon" })],
  },
  {
    id: "fire", chapter: "04 / Place an order", title: "Send the order",
    narration: "Once ready, Aya explicitly sends the order to the kitchen. Only now is the salmon ticket sent. The app does not choose a substitute for Dana.",
    caption: "Explicit send → salmon ticket to kitchen · no automatic dietary swap",
    minimum: 11, panel: "order", beats: [floor(3500, { type: "fire", table: "4" })],
  },
  {
    id: "variation", chapter: "05 / Different guests", title: "A walk-in starts unknown",
    narration: "The same practice can handle a walk-in without a booking. No saved preference does not mean no preference: ask the guest and record only what they share.",
    caption: "Walk-in · no booking · preferences unknown until shared",
    minimum: 11, panel: "variation", fallback: "Walk-in practice: no saved guest preferences",
    beats: [{ at: 0, kind: "go", room: "walk-in" }, { at: 1000, kind: "select", target: { screen: "guest", table: "3", seat: 1 } }, ring(1500, "tap")],
  },
  {
    id: "handover", chapter: "05 / Work together", title: "Carry the open question forward",
    narration: "Back at table four, Aya hands over the dressing preference and the open dairy question. Mei can follow up with Ken before anyone gives Dana an answer.",
    caption: "Handover · dressing on the side · dairy question still open",
    minimum: 12, panel: "chat", channel: "manager",
    beats: [{ at: 0, kind: "go", room: "diner" }, { at: 3000, kind: "handover" }, status(5500, "manager", "sent"), status(7500, "manager", "seen")],
  },
  {
    id: "close", chapter: "Harbor Table", title: "Practice together. Serve with care.",
    narration: "Omotenashi helps people learn and work together. It supports the team; it does not replace the kitchen's expertise or its checks.",
    caption: "Training and teamwork · kitchen expertise remains essential",
    minimum: 9, card: "end",
  },
];
export const teaserSceneIds = ["title", "note", "close"];
export const teaser = teaserSceneIds;
export const poster = { scene: "title", at: 2000 };
