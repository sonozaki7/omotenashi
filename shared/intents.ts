// Deterministic routing for deliberate voice notes and team messages.
// Dish and allergen lookup are also shared by the server connectors.
import type { Action, AllergenId, Floor } from "./contract.js";
import { channelById, tableById } from "./engine.js";

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, for: 4, five: 5, six: 6, seven: 7,
  eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15,
  sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20,
  thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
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

interface IntentContext {
  table?: string;
  seat?: number;
  /** Set only while deliberately recording a message to a selected chat. */
  channel?: string;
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

// The mic accepts only explicit notes, messages and confirmation controls.
// Ignored speech never leaves this router as text.
type VoiceNote = Extract<Action, { type: "note" }>;
type VoiceMessage = Extract<Action, { type: "message" }>;
export type VoiceAction = VoiceNote | VoiceMessage;
type Control = "yes" | "no" | "undo";

type Routed =
  | { kind: "control"; control: Control }
  | { kind: "note"; action: VoiceNote }
  | { kind: "message"; action: VoiceMessage }
  | { kind: "ignore" };

const IGNORE: Routed = { kind: "ignore" };
const PREFIX = /^(?:tell|message|ask|send|ping|text)\s+/i;
const TABLE_LABEL = "(?:[a-z]+-?\\d+|bar \\d+|\\d+)";
const TABLE_REF = `table +${TABLE_LABEL}`;
const SEAT_REF = "seat +\\d+";
const REF = new RegExp(`\\b(?:table +(${TABLE_LABEL})|seat +(\\d+))\\b`, "gi");
const MAX_VOICE_TEXT = 160;

function voiceText(text: string, max = MAX_VOICE_TEXT): string {
  const clean = text.trim().replace(/\s+/g, " ")
    .replace(/\b(twenty|thirty|forty|fifty|sixty|seventy|eighty|ninety)[ -](one|two|three|four|five|six|seven|eight|nine)\b/gi,
      (_, tens: string, units: string) => String(NUMBER_WORDS[tens.toLowerCase()]! + NUMBER_WORDS[units.toLowerCase()]!))
    .replace(/\b[a-z]+\b/gi, (word) => {
    // "for" is normally a preposition, not an ASR substitution for "four".
    const value = word.toLowerCase() === "for" ? undefined : NUMBER_WORDS[word.toLowerCase()];
    return typeof value === "number" ? String(value) : word;
  });
  return (clean.charAt(0).toUpperCase() + clean.slice(1)).slice(0, max);
}

function refs(text: string, floor: Floor, context: IntentContext) {
  let table: string | undefined;
  let seat: number | undefined;
  let namedTable = false;
  for (const match of text.matchAll(REF)) {
    if (match[1] && !namedTable) {
      const label = normalize(match[1]);
      table = floor.tables.find((item) => normalize(item.id) === label || normalize(item.label) === label)?.id;
      namedTable = true;
    } else if (match[2] && seat === undefined) {
      seat = Number(match[2]);
    }
  }
  if (!namedTable) {
    table = context.table ?? (seat !== undefined && floor.mode === "counter" ? floor.tables[0]?.id : undefined);
    seat ??= context.seat;
  }
  return {
    table, seat,
    valid: (!namedTable || !!table) && (seat === undefined || (seat >= 1 && seat <= (tableById(floor, table)?.capacity ?? 12))),
  };
}

const LOCATION = `(?:${TABLE_REF}(?:[, ]+${SEAT_REF})?|${SEAT_REF}(?:[, ]+(?:at )?${TABLE_REF})?)`;
const NOTE_BEFORE = new RegExp(`^(${LOCATION})[, :]+(?:note|remember)\\b[, :]*`, "i");
const NOTE_AFTER = new RegExp(`^(?:for |at |on )?(${LOCATION})\\b[, :]*`, "i");

export function routeUtterance(raw: string, floor: Floor, context: IntentContext = {}): Routed {
  const text = raw.trim().replace(/^(?:hey\s+)?omo(?:tenashi)?\b[,.:!\s]*/i, "").trim();
  if (!text) return IGNORE;
  const control = text.toLowerCase().replace(/[.,!?\s]+$/, "");
  if (/^(yes|send|ok|okay)$/.test(control)) return { kind: "control", control: "yes" };
  if (/^(cancel|no|stop)$/.test(control)) return { kind: "control", control: "no" };
  if (control === "undo") return { kind: "control", control: "undo" };

  const picked = channelById(floor, context.channel);
  if (picked) return routeMessage(text, floor, picked.id);

  const words = voiceText(text, MAX_VOICE_TEXT + 80);
  const noteHead = /^(?:shift note|note|remember)\b[, : ]*/i.exec(words);
  const before = NOTE_BEFORE.exec(words);
  if (noteHead || before) {
    const shiftNote = /^shift note\b/i.test(words);
    let body = words.slice((noteHead ?? before)![0].length);
    const after = NOTE_AFTER.exec(body);
    if (after && !before && !shiftNote) body = body.slice(after[0].length);
    const target = refs(before?.[1] ?? after?.[1] ?? body, floor, context);
    const content = voiceText(body);
    if (!/[a-z0-9]/i.test(content) || (!shiftNote && (!target.valid || (target.seat !== undefined && !target.table)))) return IGNORE;
    return {
      kind: "note",
      action: {
        type: "note", text: content,
        ...(!shiftNote && target.table ? { table: target.table } : {}),
        ...(!shiftNote && target.seat !== undefined ? { seat: target.seat } : {}),
      },
    };
  }

  const prefixed = PREFIX.test(text);
  const candidate = text.replace(PREFIX, "").replace(/^to\s+/i, "").replace(/^the\s+/i, "");
  const names = floor.channels.flatMap((channel) => [channel.id, channel.name, ...(channel.aliases ?? [])])
    .sort((a, b) => b.length - a.length);
  let channel: ReturnType<typeof channelById>;
  let body = text;
  for (const name of names) {
    const undecorated = name.replace(/^the\s+/i, "");
    if (!candidate.toLowerCase().startsWith(undecorated.toLowerCase())) continue;
    const tail = candidate.slice(undecorated.length);
    if (!(prefixed ? /^[, :]+/ : /^\s*[,：:]/).test(tail)) continue;
    channel = channelById(floor, name);
    body = tail.replace(/^[,：:\s]+/, "").replace(/^(?:that|to)(?:\s+|$)/i, "");
    break;
  }
  return channel ? routeMessage(body, floor, channel.id) : IGNORE;
}

function routeMessage(body: string, floor: Floor, channel: string): Routed {
  const content = voiceText(body);
  if (!/[a-z0-9]/i.test(content)) return IGNORE;
  const target = refs(content, floor, {});
  return {
    kind: "message",
    action: {
      type: "message", channel, text: content,
      ...(target.valid && target.table ? { table: target.table } : {}),
      ...(target.valid && target.seat !== undefined ? { seat: target.seat } : {}),
    },
  };
}
