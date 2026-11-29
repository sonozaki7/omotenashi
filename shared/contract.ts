// Types shared by the glasses app, the website simulator and the server.
// Pure data: no DOM, no Node APIs.

/** Which kind of room the glasses are running. */
export type Mode = "floor" | "counter";

/** The nine major allergens (US FDA "Big 9") plus alcohol, which guests ask about just as often. */
export type AllergenId =
  | "peanut"
  | "treenut"
  | "shellfish"
  | "fish"
  | "dairy"
  | "egg"
  | "gluten"
  | "soy"
  | "sesame"
  | "alcohol";

export const ALLERGENS: readonly AllergenId[] = [
  "peanut", "treenut", "shellfish", "fish", "dairy", "egg", "gluten", "soy", "sesame", "alcohol",
];

export const ALLERGEN_NAME: Record<AllergenId, string> = {
  peanut: "Peanut",
  treenut: "Tree nut",
  shellfish: "Shellfish",
  fish: "Fish",
  dairy: "Dairy",
  egg: "Egg",
  gluten: "Gluten",
  soy: "Soy",
  sesame: "Sesame",
  alcohol: "Alcohol",
};

/** Short labels for under an icon (about 6 letters). */
export const ALLERGEN_SHORT: Record<AllergenId, string> = {
  peanut: "Peanut",
  treenut: "Nuts",
  shellfish: "Shell",
  fish: "Fish",
  dairy: "Dairy",
  egg: "Egg",
  gluten: "Gluten",
  soy: "Soy",
  sesame: "Sesame",
  alcohol: "Alcohol",
};

/** severe = medical (anaphylaxis); avoid = intolerance or diet; pref = a dislike. */
type Severity = "severe" | "avoid" | "pref";

export interface Restriction {
  allergen: AllergenId;
  severity: Severity;
}

/** Small facts about a guest that change how you serve them. Each one is an icon on the glasses. */
export type GuestTag = "vip" | "regular" | "birthday" | "anniversary" | "kid" | "accessible" | "first" | "rush";

export const TAG_NAME: Record<GuestTag, string> = {
  vip: "VIP",
  regular: "Regular",
  birthday: "Birthday",
  anniversary: "Anniversary",
  kid: "Child",
  accessible: "Accessible seat",
  first: "First visit",
  rush: "In a hurry",
};

type Pace = "slow" | "steady" | "fast";

export interface Seat {
  n: number;
  name?: string;
  restrictions: Restriction[];
  tags: GuestTag[];
  /** Free notes in the guest's or staff's words: "less wasabi", "sake: junmai". */
  notes: string[];
  prefs?: string[];
  visits?: number;
  lastVisit?: string;
  favorite?: string;
  hand?: "left" | "right";
  language?: string;
  /** Counter mode: this guest finished the current course. */
  done?: boolean;
  /** Counter mode: when they finished, for pacing. */
  doneAt?: number;
  pace?: Pace;
  /** Counter mode: course id -> dish id served instead (an allergy swap). */
  swaps: Record<string, string>;
}

export type Station = "grill" | "fry" | "cold" | "bar" | "pastry" | "sushi";

export interface Dish {
  id: string;
  name: string;
  /** Short name for a glasses row. */
  short: string;
  allergens: AllergenId[];
  station: Station;
  /** Diner: where on the menu. Counter: the course this dish is. */
  section: "drinks" | "starters" | "mains" | "sides" | "dessert" | "course";
  /** Substitute dish id per allergen ("no shellfish? serve this"). */
  subs?: Partial<Record<AllergenId, string>>;
  /** Out for the night. */
  out?: boolean;
  romaji?: string;
  origin?: string;
  season?: string;
  prep?: string;
  serve?: string;
  tip?: string;
  pairing?: string;
  description?: string;
  /** Counter: one-line description the chef says when serving. */
  say?: string;
}

type LineStatus = "draft" | "sent" | "firing" | "up" | "served";

export interface OrderLine {
  id: string;
  dish: string;
  seat?: number;
  status: LineStatus;
  at: number;
  /** When the kitchen called it up. */
  upAt?: number;
  note?: string;
}

/** Diner flow of one table, left to right. Each step is an icon on the glasses. */
export type TableState = "open" | "seated" | "ordered" | "eating" | "check" | "paid" | "dirty";

export type RequestKind = "water" | "check" | "help" | "refill" | "boxes" | "napkins";

export const REQUEST_NAME: Record<RequestKind, string> = {
  water: "Water",
  check: "Check",
  help: "Needs you",
  refill: "Refill",
  boxes: "To-go box",
  napkins: "Napkins",
};

interface GuestRequest {
  id: string;
  kind: RequestKind;
  at: number;
}

export interface Table {
  id: string;
  /** What staff call it: "4", "B2", "Bar 3". */
  label: string;
  shape: "booth" | "round" | "square" | "counter";
  capacity: number;
  state: TableState;
  seats: Seat[];
  seatedAt?: number;
  /** Last time someone from the floor touched this table. */
  touchedAt?: number;
  orders: OrderLine[];
  requests: GuestRequest[];
  /** Name on the booking, when there is one. */
  party?: string;
}

export interface Course {
  id: string;
  dish: string;
  targetMinutes?: number;
}

export interface Reservation {
  id: string;
  name: string;
  guests: number;
  at: number;
  table?: string;
  tags: GuestTag[];
  restrictions: { seat?: number; allergen: AllergenId; severity: Severity }[];
  notes: string[];
  arrived?: boolean;
}

/** Anything that wants a person. Sorted by priority, then age. */
export type AlertKind =
  | "allergy"
  | "food-up"
  | "request"
  | "check-in"
  | "arriving"
  | "out"
  | "course-clear"
  | "kitchen"
  | "message";

export interface Alert {
  id: string;
  kind: AlertKind;
  table?: string;
  seat?: number;
  dish?: string;
  /** The words: short, for one glasses row. */
  text: string;
  at: number;
  /** 4 = interrupt (allergy), 3 = now, 2 = soon, 1 = fyi. Same scale as text brightness. */
  priority: 1 | 2 | 3 | 4;
  /** For a conflict: a menu-listed alternative for the kitchen to verify, not clearance. */
  swapTo?: string;
}

interface Venue {
  name: string;
  kind: string;
  /** Section or station of the person wearing the glasses. */
  section: string;
}

/**
 * A team group chat the wearer can message by voice or with the ring: the back kitchen, the bar,
 * management, housekeeping, the front desk. On the server each one is a Telegram group.
 */
export interface Channel {
  /** Stable id: "kitchen", "bar", "manager", "housekeeping", "frontdesk", "concierge", "maintenance". */
  id: string;
  /** What the glasses show: "Kitchen". */
  name: string;
  /** Icon id from shared/icons.ts. */
  icon: string;
  /** Other spoken names that route a message here: "back", "the pass", "management". */
  aliases?: string[];
  /** One-tap replies the glasses offer for this channel ("On it", "5 min"). */
  quick?: string[];
}

/** Delivery of a message the wearer sent: pending until the server posts it, seen when the team taps Seen. */
export type MessageStatus = "pending" | "sent" | "seen" | "failed";

export interface TeamMessage {
  id: string;
  channel: string;
  /** out = the wearer sent it; in = someone on the team sent it. */
  dir: "in" | "out";
  text: string;
  at: number;
  /** Who wrote an incoming message ("Ken", "Front desk"). */
  from?: string;
  /** Outgoing only. */
  status?: MessageStatus;
  /** The table (or the counter) and seat it is about, when it is about one. */
  table?: string;
  seat?: number;
  /** Incoming only: the wearer has seen it. */
  read?: boolean;
  /** Explicitly completed by staff; a Seen acknowledgement alone never completes a request. */
  resolved?: boolean;
}

/** Something the wearer said to remember: about a seat, a table, or the shift. */
export interface Note {
  id: string;
  at: number;
  text: string;
  table?: string;
  seat?: number;
}

export interface Floor {
  mode: Mode;
  venue: Venue;
  now: number;
  tables: Table[];
  menu: Dish[];
  /** Counter mode: the fixed omakase sequence. */
  courses: Course[];
  /** Counter mode: index into `courses` of the course being eaten. */
  course: number;
  /** Counter mode: when the current course went out. */
  courseAt?: number;
  reservations: Reservation[];
  /** Derived on every change by `refresh()`: what wants a person right now. */
  alerts: Alert[];
  /** Alert ids someone already dealt with. */
  acked: string[];
  /** Short kitchen FYIs (86s, timings), newest first. Shown for a few minutes. */
  kitchen: { at: number; text: string }[];
  /** The team group chats this venue uses. */
  channels: Channel[];
  /** Team messages in and out, newest first (capped). */
  messages: TeamMessage[];
  /** Notes taken this shift, newest first (capped). Seat notes also live on the seat. */
  notes: Note[];
  /** Monotonic id counter, so ids are stable in tests. */
  seq: number;
}

export type Action =
  | { type: "seat"; table: string; guests: number; party?: string }
  | { type: "order"; table: string; dish: string; seat?: number; note?: string }
  | { type: "fire"; table: string }
  | { type: "remove-draft"; table: string; line: string }
  | { type: "up"; table: string; dish?: string }
  | { type: "serve"; table: string }
  | { type: "request"; table: string; kind: RequestKind }
  | { type: "done-request"; table: string; kind?: RequestKind }
  | { type: "check"; table: string }
  | { type: "paid"; table: string }
  | { type: "clear"; table: string }
  | { type: "restrict"; table: string; seat?: number; allergen: AllergenId; severity: Severity }
  | { type: "tag"; table: string; seat?: number; tag: GuestTag }
  /** No table: a shift note. With a table (and seat): also kept on that guest. */
  | { type: "note"; table?: string; seat?: number; text: string }
  | { type: "swap"; table: string; seat?: number; from: string; to: string }
  | { type: "out"; dish: string }
  | { type: "ack"; alert: string }
  | { type: "seat-done"; seat: number }
  | { type: "next-course" }
  | { type: "kitchen"; text: string; table?: string }
  | { type: "arrive"; reservation: string; table?: string }
  /** The wearer sends a team message. The server posts it to the channel's group and reports back. */
  | { type: "message"; channel: string; text: string; table?: string; seat?: number }
  /** A team member wrote to the wearer (a Telegram group message or reply). */
  | { type: "inbox"; channel: string; text: string; from?: string; table?: string; seat?: number }
  /** Delivery of an outgoing message changed (posted, or someone tapped Seen). */
  | { type: "message-status"; id: string; status: MessageStatus }
  | { type: "resolve-message"; id: string }
  /** The wearer has seen one incoming message, one channel, or (neither given) everything. */
  | { type: "read"; id?: string; channel?: string };

/** What the server should tell the team (Telegram) after an action. */
export interface Effect {
  kind: "ticket" | "fire" | "allergy" | "out" | "swap" | "course" | "note" | "message";
  text: string;
  table?: string;
  severe?: boolean;
  /** kind "message": the channel to post to and the message id to report delivery against. */
  channel?: string;
  id?: string;
}

/** Health of the connection between the glasses and the restaurant. */
export type Link = "sample" | "cloud" | "live" | "offline";
