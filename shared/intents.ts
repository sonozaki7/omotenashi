// Spoken phrase -> one floor action. Deterministic rules first: the words a server says between
// tables are short and predictable ("table four wants the check", "seat three no shellfish", "86 the
// pie"). A phrase the rules cannot place becomes a note on the table you are looking at, never a
// guess. The server may ask Claude to place it instead (apps/server/src/connectors/claude.ts), and
// the result is checked with `validateAction` before it touches the floor.

import {
  ALLERGENS,
  ALLERGEN_NAME,
  REQUEST_NAME,
  TAG_NAME,
  type Action,
  type AllergenId,
  type Floor,
  type GuestTag,
  type RequestKind,
  type Severity,
} from "./contract.js";
import { dishById, dishName, tableById } from "./engine.js";

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, twenty: 20,
};

/** Lowercase, digits for number words after "table"/"seat"/"party of", no punctuation. */
export function normalize(text: string): string {
  let out = text
    .toLowerCase()
    .replace(/[’']/g, "")
    .replace(/[^a-z0-9\s-]/g, " ")
    .replace(/-/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  out = out.replace(/\b(table|tables|seat|seats|party of|top|course|number|t|s)\s+([a-z]+)\b/g, (match, head: string, word: string) => {
    const value = NUMBER_WORDS[word];
    return value === undefined ? match : `${head} ${value}`;
  });
  // "eighty six" / "86" / "eighty-six" all mean the dish is out.
  out = out.replace(/\beighty six\b/g, "86");
  return out;
}

const ALLERGEN_WORDS: [RegExp, AllergenId][] = [
  [/\b(peanuts?|groundnuts?)\b/, "peanut"],
  [/\b(tree ?nuts?|nuts?|almonds?|walnuts?|pecans?|cashews?|pistachios?|hazelnuts?)\b/, "treenut"],
  [/\b(shellfish|shrimp|prawns?|crab|lobster|clams?|scallops?|oysters?|mussels?|shell fish)\b/, "shellfish"],
  [/\b(fish|salmon|tuna)\b/, "fish"],
  [/\b(dairy|milk|lactose|cheese|cream|butter)\b/, "dairy"],
  [/\b(eggs?)\b/, "egg"],
  [/\b(gluten|wheat|celiac|coeliac|gf)\b/, "gluten"],
  [/\b(soy|soya|soybeans?)\b/, "soy"],
  [/\b(sesame)\b/, "sesame"],
  [/\b(alcohol|sober|no booze|non alcoholic)\b/, "alcohol"],
];

export function findAllergen(text: string): AllergenId | undefined {
  for (const [pattern, allergen] of ALLERGEN_WORDS) if (pattern.test(text)) return allergen;
  return undefined;
}

function severityOf(text: string): Severity {
  if (/\b(severe|anaphyla\w*|epi ?pen|deadly|serious|celiac|coeliac|allergic|allergy)\b/.test(text)) return "severe";
  if (/\b(prefers?|doesnt like|dislikes?|rather not)\b/.test(text)) return "pref";
  return "avoid";
}

const REQUEST_WORDS: [RegExp, RequestKind][] = [
  [/\b(check|bill|tab)\b/, "check"],
  [/\b(refill|top up|another round|more coffee)\b/, "refill"],
  [/\b(water|waters)\b/, "water"],
  [/\b(box|boxes|to go|takeaway|take away)\b/, "boxes"],
  [/\b(napkins?)\b/, "napkins"],
  [/\b(manager|help|complain\w*)\b/, "help"],
];

const TAG_WORDS: [RegExp, GuestTag][] = [
  [/\bbirthday\b/, "birthday"],
  [/\banniversary\b/, "anniversary"],
  [/\bvip\b/, "vip"],
  [/\bregular\b/, "regular"],
  [/\b(kid|child|baby|high chair|booster)\b/, "kid"],
  [/\b(wheelchair|accessible|stroller)\b/, "accessible"],
  [/\b(first time|first visit)\b/, "first"],
  [/\b(in a hurry|rush|quick|catch a (flight|train|show))\b/, "rush"],
];

export interface Intent {
  action: Action;
  /** The confirmation line the glasses show before it is applied. */
  confirm: string;
  /** rules = deterministic; note = fell back to a note; claude = placed by the model (server only). */
  via: "rules" | "note" | "claude";
}

export interface IntentContext {
  /** The table the glasses are on, used when the phrase names none. */
  table?: string;
  seat?: number;
}

function numberAfter(text: string, word: string): number | undefined {
  const match = new RegExp(`\\b${word} (\\d{1,2})\\b`).exec(text);
  return match ? Number(match[1]) : undefined;
}

/** Find a dish by any word of its name or id, longest match first. */
export function findDish(floor: Floor, text: string): string | undefined {
  let best: { id: string; score: number } | undefined;
  for (const dish of floor.menu) {
    const names = [dish.short, dish.name, dish.id.replace(/-/g, " ")].map((name) => normalize(name));
    for (const name of names) {
      if (name.length > 2 && text.includes(name)) {
        if (!best || name.length > best.score) best = { id: dish.id, score: name.length };
      }
    }
    // Single distinctive word ("chowder", "uni", "pie").
    for (const word of normalize(dish.short).split(" ")) {
      if (word.length >= 3 && new RegExp(`\\b${word}\\b`).test(text) && !["the", "and", "with", "plate", "roast"].includes(word)) {
        if (!best || word.length > best.score) best = { id: dish.id, score: word.length };
      }
    }
  }
  return best?.id;
}

/** Turn one spoken sentence into one action, or a note. */
export function parseIntent(raw: string, floor: Floor, context: IntentContext = {}): Intent | null {
  const text = normalize(raw);
  if (!text) return null;
  const counter = floor.mode === "counter";
  const tableNumber = numberAfter(text, "table") ?? numberAfter(text, "t");
  const table = counter ? floor.tables[0]?.id : tableNumber !== undefined ? String(tableNumber) : context.table;
  const seat = numberAfter(text, "seat") ?? numberAfter(text, "s") ?? context.seat;
  const where = (t: string | undefined) => (counter ? "" : `T${tableById(floor, t)?.label ?? t} `);
  const seatWord = seat !== undefined ? `S${seat} ` : "";

  // 86: the kitchen is out of something.
  if (/\b86\b|\bout of\b|\bran out\b|\bsold out\b/.test(text)) {
    const dish = findDish(floor, text);
    if (dish) return { action: { type: "out", dish }, confirm: `86 ${dishName(floor, dish)}`, via: "rules" };
  }

  // Counter flow.
  if (counter) {
    if (/\b(next course|fire next|plate next|send next|next)\b/.test(text) && !/\bseat\b/.test(text)) {
      return { action: { type: "next-course" }, confirm: "Next course", via: "rules" };
    }
    if (seat !== undefined && /\b(done|finished|clear|ready)\b/.test(text)) {
      return { action: { type: "seat-done", seat }, confirm: `S${seat} clear`, via: "rules" };
    }
  }

  // Allergies and diets: "seat 2 is allergic to shellfish", "no gluten for seat 3".
  const allergen = findAllergen(text);
  if (allergen && table && /\b(allerg\w*|no|free|cant|cannot|avoid|intoleran\w*|celiac|coeliac|vegan|without)\b/.test(text)) {
    const severity = severityOf(text);
    return {
      action: { type: "restrict", table, ...(seat !== undefined ? { seat } : {}), allergen, severity },
      confirm: `${where(table)}${seatWord}no ${ALLERGEN_NAME[allergen]}${severity === "severe" ? " (severe)" : ""}`,
      via: "rules",
    };
  }

  if (!counter && table) {
    // Seating: "seat four at table six", "table six party of four".
    const party = numberAfter(text, "party of") ?? numberAfter(text, "top")
      ?? (/\bseat(ed)? (\d{1,2})\b/.exec(text) && /\btable\b/.test(text) ? Number(/\bseat(ed)? (\d{1,2})\b/.exec(text)![2]) : undefined);
    if (party !== undefined && /\b(seat|seated|sat|party|top)\b/.test(text) && !findDish(floor, text)) {
      return { action: { type: "seat", table, guests: party }, confirm: `${where(table)}seated, ${party}`, via: "rules" };
    }
    if (/\b(fire|send it|start)\b/.test(text)) return { action: { type: "fire", table }, confirm: `Fire ${where(table).trim()}`, via: "rules" };
    if (/\b(paid|closed out|settled)\b/.test(text)) return { action: { type: "paid", table }, confirm: `${where(table)}paid`, via: "rules" };
    if (/\b(bus|bussed|clear(ed)?|reset|wipe)\b/.test(text) && !/\bplates?\b/.test(text)) {
      return { action: { type: "clear", table }, confirm: `${where(table)}reset`, via: "rules" };
    }
    if (/\b(served|dropped|delivered|ran it|run it)\b/.test(text) && !/\bcheck\b/.test(text)) {
      return { action: { type: "serve", table }, confirm: `${where(table)}served`, via: "rules" };
    }
    if (/\b(dropped|drop) (the )?(check|bill)\b/.test(text)) {
      return { action: { type: "check", table }, confirm: `${where(table)}check dropped`, via: "rules" };
    }
    for (const [pattern, kind] of REQUEST_WORDS) {
      if (pattern.test(text) && /\b(wants?|needs?|asked|asking|requests?|more|another|for|please)\b/.test(text)) {
        return { action: { type: "request", table, kind }, confirm: `${where(table)}${REQUEST_NAME[kind]}`, via: "rules" };
      }
    }
  }

  // Guest tags.
  if (table) {
    for (const [pattern, tag] of TAG_WORDS) {
      if (pattern.test(text)) {
        return {
          action: { type: "tag", table, ...(seat !== undefined ? { seat } : {}), tag },
          confirm: `${where(table)}${seatWord}${TAG_NAME[tag]}`,
          via: "rules",
        };
      }
    }
  }

  // An order: "table 4 seat 2 clam chowder".
  if (!counter && table) {
    const dish = findDish(floor, text);
    if (dish && !/\b(does|is there|has|have|contain|whats in)\b/.test(text)) {
      return {
        action: { type: "order", table, ...(seat !== undefined ? { seat } : {}), dish },
        confirm: `${where(table)}${seatWord}${dishName(floor, dish)}`,
        via: "rules",
      };
    }
  }

  if (!table) return null;
  const note = raw.trim().replace(/\s+/g, " ").slice(0, 120);
  return {
    action: { type: "note", table, ...(seat !== undefined ? { seat } : {}), text: note },
    confirm: `${where(table)}${seatWord}note: ${note}`,
    via: "note",
  };
}

/** A question about the menu: "does the chowder have shellfish", "what's in the pie". */
export interface MenuAnswer {
  dish: string;
  allergen?: AllergenId;
  /** yes = contains it; no = does not; list = the allergen list was asked for. */
  verdict: "yes" | "no" | "list";
  line: string;
}

export function answerMenuQuestion(raw: string, floor: Floor): MenuAnswer | null {
  const text = normalize(raw);
  if (!/\b(does|do|is there|has|have|contain\w*|whats in|what is in|allergens?|safe)\b/.test(text)) return null;
  const dishId = findDish(floor, text);
  const dish = dishById(floor, dishId);
  if (!dish) return null;
  const allergen = findAllergen(text.replace(normalize(dish.short), "").replace(normalize(dish.name), ""));
  if (allergen) {
    const yes = dish.allergens.includes(allergen);
    return {
      dish: dish.id,
      allergen,
      verdict: yes ? "yes" : "no",
      line: `${dish.short}: ${yes ? "HAS" : "no"} ${ALLERGEN_NAME[allergen].toLowerCase()}`,
    };
  }
  return {
    dish: dish.id,
    verdict: "list",
    line: dish.allergens.length
      ? `${dish.short}: ${dish.allergens.map((id) => ALLERGEN_NAME[id].toLowerCase()).join(", ")}`
      : `${dish.short}: none of the 9`,
  };
}

/** A model's (or a client's) action must name real things before it is applied. */
export function validateAction(action: unknown, floor: Floor): Action | null {
  if (!action || typeof action !== "object") return null;
  const value = action as Record<string, unknown>;
  const type = value.type;
  const table = typeof value.table === "string" ? value.table : undefined;
  const known = (id: unknown) => typeof id === "string" && Boolean(dishById(floor, id));
  const tableOk = table !== undefined && Boolean(tableById(floor, table));
  const seat = typeof value.seat === "number" && Number.isInteger(value.seat) && value.seat > 0 && value.seat <= 12 ? value.seat : undefined;
  switch (type) {
    case "order":
      return tableOk && known(value.dish) ? { type, table: table!, dish: value.dish as string, ...(seat ? { seat } : {}) } : null;
    case "restrict":
      return tableOk && ALLERGENS.includes(value.allergen as AllergenId) && ["severe", "avoid", "pref"].includes(value.severity as string)
        ? { type, table: table!, allergen: value.allergen as AllergenId, severity: value.severity as Severity, ...(seat ? { seat } : {}) }
        : null;
    case "request":
      return tableOk && Object.keys(REQUEST_NAME).includes(value.kind as string) ? { type, table: table!, kind: value.kind as RequestKind } : null;
    case "note":
      return tableOk && typeof value.text === "string" && value.text.length > 0
        ? { type, table: table!, text: value.text.slice(0, 160), ...(seat ? { seat } : {}) }
        : null;
    case "out":
      return known(value.dish) ? { type, dish: value.dish as string } : null;
    case "seat":
      return tableOk && typeof value.guests === "number" && value.guests > 0 && value.guests <= 20 ? { type, table: table!, guests: value.guests } : null;
    case "fire":
    case "serve":
    case "check":
    case "paid":
    case "clear":
      return tableOk ? { type, table: table! } : null;
    case "next-course":
      return floor.mode === "counter" ? { type } : null;
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------------------------------
// Hands-free: the mic stays open and every utterance in the room is routed here. Most of it is guests
// talking to each other and is dropped on the spot (never stored). Only four things get through:
//   control   "yes", "cancel", "undo", "skip": the ring's tap and double-tap, said out loud
//   command   staff phrasing ("seat 3 done", "table 4 wants the check", "86 the uni"), or anything after
//             the wake word ("Omo, ...")
//   question  "does the chowder have dairy?" (from anyone: answering it is harmless and useful)
//   suggest   something a guest said that the staff should know ("I'm allergic to shellfish"), or the
//             chef calling out the next course; shown for a "yes", never applied silently

export type Control = "yes" | "no" | "undo" | "back" | "next" | "skip";

export type Routed =
  | { kind: "control"; control: Control; heard: string }
  | { kind: "command"; intent: Intent; heard: string }
  | { kind: "question"; answer: MenuAnswer; heard: string }
  | { kind: "suggest"; intent: Intent; reason: string; heard: string; auto: boolean }
  | { kind: "ignore"; heard: string };

const WAKE = /^(hey |ok |okay )?(omo|omotenashi|oh mo|omo tenashi)\b[\s,]*/;

const CONTROLS: [RegExp, Control][] = [
  [/^(yes|yeah|yep|yup|confirm|do it|go|go ahead|sure|okay|ok|correct|got it|done)$/, "yes"],
  [/^(no|nope|cancel|stop|never mind|nevermind|wait|hold on)$/, "no"],
  [/^(undo|undo that|take that back|scratch that)$/, "undo"],
  [/^(back|go back)$/, "back"],
  [/^(down|next one|next item)$/, "next"],
  [/^(skip|later|not now|dismiss|ignore)$/, "skip"],
];

/** Staff talk is short and starts with where: a table, a seat, 86, fire, next course. */
const STAFF = /^(table|seat|t|s) \d{1,2}\b|^86\b|\b86\b|^fire\b|\bnext course\b|^(we are|were) out of\b|^all clear\b|^(plate|send) next\b/;

const GUEST_DIET = /\b(im|i am|she is|shes|he is|hes|we are|were|they are|theyre|my (wife|husband|son|daughter|friend|partner|kid) is)\b.{0,20}\b(allergic|intolerant|celiac|coeliac|vegan|vegetarian|pescatarian|lactose)\b|\b(cant|cannot|dont|do not|shouldnt) (eat|have)\b|\bno \w+ for me\b|\ballergy\b/;

function stripWake(text: string): { text: string; woke: boolean } {
  const match = WAKE.exec(text);
  return match ? { text: text.slice(match[0].length).trim(), woke: true } : { text, woke: false };
}

/** Course call-out: the chef names the next course's dish while every seat is clear. */
function courseCallout(text: string, floor: Floor): boolean {
  if (floor.mode !== "counter") return false;
  const next = floor.courses[floor.course + 1];
  const dish = dishById(floor, next?.dish);
  if (!dish) return false;
  const words = [normalize(dish.short), ...normalize(dish.say ?? "").split(" ").filter((word) => word.length >= 6)];
  return words.some((word) => word.length >= 3 && new RegExp(`\\b${word}\\b`).test(text));
}

export function routeUtterance(raw: string, floor: Floor, context: IntentContext = {}): Routed {
  const heard = raw.trim();
  const normalized = normalize(heard);
  if (!normalized) return { kind: "ignore", heard };
  const { text, woke } = stripWake(normalized);

  for (const [pattern, control] of CONTROLS) if (pattern.test(text)) return { kind: "control", control, heard };

  const answer = answerMenuQuestion(text, floor);
  if (answer) return { kind: "question", answer, heard };

  if (woke || STAFF.test(text)) {
    const intent = parseIntent(text, floor, context);
    // Without the wake word, a staff-shaped phrase must parse into a real action: no free notes.
    if (intent && (woke || intent.via !== "note")) return { kind: "command", intent, heard };
  }

  if (GUEST_DIET.test(text)) {
    const allergen = findAllergen(text);
    const table = floor.mode === "counter" ? floor.tables[0]?.id : context.table;
    if (allergen && table) {
      const severity = severityOf(text) === "pref" ? "pref" : /\b(allergic|allergy|celiac|coeliac|epi ?pen)\b/.test(text) ? "severe" : "avoid";
      const seat = context.seat;
      return {
        kind: "suggest",
        intent: {
          action: { type: "restrict", table, ...(seat !== undefined ? { seat } : {}), allergen, severity },
          confirm: `${floor.mode === "counter" ? "" : `T${tableById(floor, table)?.label ?? table} `}${seat !== undefined ? `S${seat} ` : ""}no ${ALLERGEN_NAME[allergen]}${severity === "severe" ? " (severe)" : ""}`,
          via: "rules",
        },
        reason: "A guest said",
        heard,
        auto: false,
      };
    }
  }

  if (courseCallout(text, floor)) {
    const counter = floor.tables[0];
    const clear = counter ? counter.seats.filter((seat) => seat.done).length : 0;
    if (counter && clear >= counter.seats.length - 1) {
      const next = floor.courses[floor.course + 1]!;
      return {
        kind: "suggest",
        intent: { action: { type: "next-course" }, confirm: `Next course: ${dishName(floor, next.dish)}`, via: "rules" },
        reason: "You called it",
        heard,
        auto: true,
      };
    }
  }

  return { kind: "ignore", heard };
}
