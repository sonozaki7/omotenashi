// The two sample rooms every surface starts on: a US diner mid-dinner rush, and an eight-seat omakase
// counter. All names and dishes are fictional. `script` is what happens next, so the sample feels alive
// without a kitchen: food comes up, a guest waves, a booking walks in.

import type { Action, Channel, Course, Dish, Floor, Mode, Reservation, Seat, Table } from "./contract.js";

const MIN = 60_000;

function seat(n: number, extra: Partial<Seat> = {}): Seat {
  return { n, restrictions: [], tags: [], notes: [], swaps: {}, ...extra };
}

function seats(count: number): Seat[] {
  return Array.from({ length: count }, (_, index) => seat(index + 1));
}

// ---------------------------------------------------------------------------------------------------
// Diner

export const DINER_MENU: Dish[] = [
  { id: "coffee", name: "Bottomless coffee", short: "Coffee", allergens: [], station: "bar", section: "drinks" },
  { id: "shake", name: "Vanilla milkshake", short: "Shake", allergens: ["dairy"], station: "bar", section: "drinks", subs: { dairy: "lemonade" } },
  { id: "lemonade", name: "Fresh lemonade", short: "Lemonade", allergens: [], station: "bar", section: "drinks" },
  { id: "chowder", name: "New England clam chowder", short: "Clam chowder", allergens: ["shellfish", "dairy", "gluten"], station: "cold", section: "starters", subs: { shellfish: "tomato-soup", dairy: "tomato-soup" } },
  { id: "tomato-soup", name: "Roast tomato soup", short: "Tomato soup", allergens: [], station: "cold", section: "starters" },
  { id: "wings", name: "Buffalo wings", short: "Wings", allergens: ["dairy"], station: "fry", section: "starters" },
  { id: "satay", name: "Chicken satay, peanut sauce", short: "Satay", allergens: ["peanut", "soy"], station: "grill", section: "starters", subs: { peanut: "wings" } },
  { id: "burger", name: "Classic cheeseburger", short: "Cheeseburger", allergens: ["dairy", "gluten", "sesame"], station: "grill", section: "mains", subs: { gluten: "burger-gf", sesame: "burger-gf" } },
  { id: "burger-gf", name: "Cheeseburger, lettuce wrap", short: "Burger, lettuce wrap", allergens: ["dairy"], station: "grill", section: "mains" },
  { id: "shrimp", name: "Shrimp po'boy", short: "Shrimp po'boy", allergens: ["shellfish", "gluten", "egg"], station: "fry", section: "mains", subs: { shellfish: "chicken-sand" } },
  { id: "chicken-sand", name: "Fried chicken sandwich", short: "Chicken sandwich", allergens: ["gluten", "egg", "dairy"], station: "fry", section: "mains" },
  { id: "pancakes", name: "Buttermilk pancakes", short: "Pancakes", allergens: ["gluten", "dairy", "egg"], station: "grill", section: "mains" },
  { id: "salmon", name: "Grilled salmon plate", short: "Salmon", allergens: ["fish"], station: "grill", section: "mains", subs: { fish: "steak" } },
  { id: "steak", name: "Steak and eggs", short: "Steak & eggs", allergens: ["egg"], station: "grill", section: "mains" },
  { id: "fries", name: "Fries", short: "Fries", allergens: [], station: "fry", section: "sides" },
  { id: "pie", name: "Pecan pie", short: "Pecan pie", allergens: ["treenut", "gluten", "dairy", "egg"], station: "pastry", section: "dessert", subs: { treenut: "sundae" } },
  { id: "sundae", name: "Hot fudge sundae", short: "Sundae", allergens: ["dairy"], station: "pastry", section: "dessert" },
];

function dinerTables(now: number): Table[] {
  const t = (id: string, extra: Partial<Table>): Table => ({
    id, label: id, shape: "square", capacity: 4, state: "open", seats: [], orders: [], requests: [], ...extra,
  });
  return [
    t("1", {
      shape: "booth", state: "eating", seatedAt: now - 38 * MIN, touchedAt: now - 9 * MIN,
      seats: seats(2),
      orders: [
        { id: "o1", dish: "burger", seat: 1, status: "served", at: now - 30 * MIN },
        { id: "o2", dish: "pancakes", seat: 2, status: "served", at: now - 30 * MIN },
      ],
    }),
    t("2", {
      shape: "booth", state: "ordered", seatedAt: now - 22 * MIN, touchedAt: now - 6 * MIN, party: "Okafor",
      seats: [seat(1), seat(2, { restrictions: [{ allergen: "peanut", severity: "severe" }] }), seat(3, { tags: ["kid"] }), seat(4)],
      orders: [
        { id: "o3", dish: "wings", seat: 1, status: "firing", at: now - 8 * MIN },
        { id: "o4", dish: "burger-gf", seat: 2, status: "firing", at: now - 8 * MIN },
        { id: "o5", dish: "pancakes", seat: 3, status: "firing", at: now - 8 * MIN },
        { id: "o6", dish: "steak", seat: 4, status: "firing", at: now - 8 * MIN },
      ],
    }),
    t("3", { shape: "square", state: "dirty", touchedAt: now - 3 * MIN }),
    t("4", {
      shape: "booth", state: "ordered", seatedAt: now - 15 * MIN, touchedAt: now - 4 * MIN, party: "Rivera",
      seats: [
        seat(1, { tags: ["birthday"] }),
        seat(2, { name: "Dana", restrictions: [{ allergen: "shellfish", severity: "severe" }] }),
        seat(3, { restrictions: [{ allergen: "gluten", severity: "avoid" }] }),
      ],
      orders: [
        { id: "o7", dish: "shake", seat: 1, status: "served", at: now - 12 * MIN },
        { id: "o8", dish: "salmon", seat: 1, status: "sent", at: now - 2 * MIN },
        { id: "o9", dish: "burger-gf", seat: 3, status: "sent", at: now - 2 * MIN },
      ],
    }),
    t("5", { shape: "round", capacity: 6, state: "open" }),
    t("6", {
      shape: "square", state: "check", seatedAt: now - 64 * MIN, touchedAt: now - 2 * MIN,
      seats: seats(2),
      requests: [{ id: "r1", kind: "check", at: now - 2 * MIN }],
      orders: [{ id: "o10", dish: "steak", seat: 1, status: "served", at: now - 50 * MIN }],
    }),
    t("7", {
      shape: "square", state: "eating", seatedAt: now - 31 * MIN, touchedAt: now - 14 * MIN,
      seats: [seat(1, { tags: ["regular"], name: "Walt", notes: ["coffee black, keep it full"] }), seat(2)],
      orders: [
        { id: "o11", dish: "steak", seat: 1, status: "served", at: now - 25 * MIN },
        { id: "o12", dish: "salmon", seat: 2, status: "served", at: now - 25 * MIN },
      ],
    }),
    t("8", { shape: "round", capacity: 6, state: "open" }),
  ];
}

function dinerReservations(now: number): Reservation[] {
  return [
    {
      id: "res-park", name: "Park", guests: 5, at: now + 6 * MIN, table: "5", tags: ["anniversary"],
      restrictions: [{ allergen: "treenut", severity: "severe" }], notes: ["window if possible"],
    },
  ];
}

/** The diner's team chats (Telegram groups on the server). */
export const DINER_CHANNELS: Channel[] = [
  { id: "kitchen", name: "Kitchen", icon: "chef", aliases: ["back", "the back", "the pass", "pass", "line", "cooks", "cook", "grill"], quick: ["On it", "2 min", "Thanks"] },
  { id: "bar", name: "Bar", icon: "cup", aliases: ["bartender", "drinks"], quick: ["On it", "Thanks"] },
  { id: "manager", name: "Manager", icon: "vip", aliases: ["management", "the manager", "floor manager", "gm"], quick: ["On my way", "Yes", "No"] },
  { id: "host", name: "Host", icon: "door", aliases: ["host stand", "hostess", "front", "front door"], quick: ["Seat them", "5 min", "Thanks"] },
];

/** The omakase counter's team chats. */
export const COUNTER_CHANNELS: Channel[] = [
  { id: "kitchen", name: "Back kitchen", icon: "chef", aliases: ["kitchen", "back", "the back", "prep"], quick: ["On it", "2 min", "Thanks"] },
  { id: "front", name: "Front of house", icon: "door", aliases: ["front", "hall", "host", "floor", "service"], quick: ["On it", "Thanks"] },
  { id: "manager", name: "Manager", icon: "vip", aliases: ["management", "the manager", "okami", "owner"], quick: ["Yes", "No", "Later"] },
  { id: "sake", name: "Sake", icon: "cup", aliases: ["sommelier", "drinks", "bar"], quick: ["On it", "Thanks"] },
];

export function dinerFloor(now: number): Floor {
  return {
    mode: "floor",
    venue: { name: "Rosie's Diner", kind: "Diner", section: "B" },
    now,
    tables: dinerTables(now),
    menu: DINER_MENU,
    courses: [],
    course: 0,
    reservations: dinerReservations(now),
    alerts: [],
    acked: [],
    kitchen: [],
    channels: DINER_CHANNELS,
    messages: [],
    notes: [],
    seq: 100,
  };
}

// ---------------------------------------------------------------------------------------------------
// Omakase counter

export const COUNTER_MENU: Dish[] = [
  { id: "sakizuke", name: "Sakizuke: ankimo, ponzu jelly", short: "Ankimo", allergens: ["fish", "soy", "gluten"], station: "cold", section: "course", say: "Monkfish liver, ponzu jelly", subs: { gluten: "sakizuke-gf", fish: "sakizuke-veg" } },
  { id: "sakizuke-gf", name: "Ankimo, tamari jelly", short: "Ankimo (tamari)", allergens: ["fish", "soy"], station: "cold", section: "course", say: "Monkfish liver, tamari jelly" },
  { id: "sakizuke-veg", name: "Goma-dofu", short: "Goma-dofu", allergens: ["sesame"], station: "cold", section: "course", say: "Sesame tofu, wasabi" },
  { id: "hirame", name: "Hirame, kombu-cured", short: "Hirame", allergens: ["fish"], station: "sushi", section: "course", say: "Fluke, cured in kombu" },
  { id: "kinmedai", name: "Kinmedai aburi", short: "Kinmedai", allergens: ["fish"], station: "sushi", section: "course", say: "Golden-eye snapper, seared, yuzu salt" },
  { id: "hotate", name: "Hotate, sudachi", short: "Hotate", allergens: ["shellfish"], station: "sushi", section: "course", say: "Hokkaido scallop, sudachi", subs: { shellfish: "kanpachi" } },
  { id: "kanpachi", name: "Kanpachi", short: "Kanpachi", allergens: ["fish"], station: "sushi", section: "course", say: "Amberjack, a little ginger" },
  { id: "chawanmushi", name: "Chawanmushi, crab", short: "Chawanmushi", allergens: ["egg", "shellfish", "soy"], station: "cold", section: "course", say: "Egg custard, snow crab", subs: { shellfish: "chawanmushi-plain", egg: "suimono" } },
  { id: "chawanmushi-plain", name: "Chawanmushi, ginkgo", short: "Chawanmushi (ginkgo)", allergens: ["egg", "soy"], station: "cold", section: "course", say: "Egg custard, ginkgo" },
  { id: "suimono", name: "Suimono", short: "Suimono", allergens: ["fish"], station: "cold", section: "course", say: "Clear dashi, mitsuba" },
  { id: "akami", name: "Akami zuke", short: "Akami", allergens: ["fish", "soy", "gluten"], station: "sushi", section: "course", say: "Lean tuna, soy-marinated", subs: { gluten: "akami-gf" } },
  { id: "akami-gf", name: "Akami, tamari zuke", short: "Akami (tamari)", allergens: ["fish", "soy"], station: "sushi", section: "course", say: "Lean tuna, tamari-marinated" },
  { id: "chutoro", name: "Chutoro", short: "Chutoro", allergens: ["fish"], station: "sushi", section: "course", say: "Medium-fat tuna" },
  { id: "kohada", name: "Kohada", short: "Kohada", allergens: ["fish"], station: "sushi", section: "course", say: "Gizzard shad, vinegar-cured" },
  { id: "ebi", name: "Kuruma ebi", short: "Ebi", allergens: ["shellfish"], station: "sushi", section: "course", say: "Tiger prawn, just poached", subs: { shellfish: "aji" } },
  { id: "aji", name: "Aji", short: "Aji", allergens: ["fish"], station: "sushi", section: "course", say: "Horse mackerel, scallion, ginger" },
  { id: "uni", name: "Uni, Hokkaido", short: "Uni", allergens: ["shellfish"], station: "sushi", section: "course", say: "Sea urchin from Hokkaido", subs: { shellfish: "ikura" } },
  { id: "ikura", name: "Ikura", short: "Ikura", allergens: ["fish"], station: "sushi", section: "course", say: "Salmon roe, house-cured" },
  { id: "anago", name: "Anago, tsume", short: "Anago", allergens: ["fish", "soy", "gluten"], station: "sushi", section: "course", say: "Sea eel, sweet tsume glaze" },
  { id: "tamago", name: "Tamago", short: "Tamago", allergens: ["egg", "fish"], station: "sushi", section: "course", say: "Sweet omelette, shrimp-free" },
  { id: "miso", name: "Akadashi", short: "Akadashi", allergens: ["soy", "fish"], station: "cold", section: "course", say: "Red miso soup" },
  { id: "dessert", name: "Hojicha panna cotta", short: "Hojicha", allergens: ["dairy"], station: "pastry", section: "course", say: "Roasted tea panna cotta", subs: { dairy: "melon" } },
  { id: "melon", name: "Shizuoka melon", short: "Melon", allergens: [], station: "pastry", section: "course", say: "Crown melon" },
];

export const COUNTER_COURSES: Course[] = [
  "sakizuke", "hirame", "kinmedai", "hotate", "chawanmushi", "akami", "chutoro", "kohada",
  "ebi", "uni", "anago", "tamago", "miso", "dessert",
].map((dish, index) => ({ id: `c${index + 1}`, dish }));

function counterSeats(now: number): Seat[] {
  return [
    seat(1, { name: "Mr. Tanaka", tags: ["regular", "vip"], notes: ["less wasabi", "sake: Juyondai"], pace: "fast", done: true, doneAt: now - 1 * MIN }),
    seat(2, { name: "Mrs. Tanaka", tags: ["regular"], notes: ["smaller rice"], done: true, doneAt: now - 1 * MIN }),
    seat(3, { name: "Ms. Chen", restrictions: [{ allergen: "shellfish", severity: "severe" }], tags: ["first"], notes: [] }),
    seat(4, { name: "Mr. Moreau", tags: ["anniversary"], notes: ["proposing at dessert, candle"], done: true, doneAt: now - 2 * MIN }),
    seat(5, { name: "Ms. Laurent", tags: ["anniversary"], restrictions: [{ allergen: "dairy", severity: "avoid" }], notes: [], done: true, doneAt: now - 2 * MIN }),
    seat(6, { name: "Mr. Silva", restrictions: [{ allergen: "gluten", severity: "severe" }], notes: ["celiac: tamari only"], pace: "slow", swaps: { c1: "sakizuke-gf" } }),
    seat(7, { name: "Dr. Iyer", notes: ["left-handed"], done: true, doneAt: now }),
    seat(8, { name: "Mr. Iyer", tags: ["kid"], notes: ["12 years old: no wasabi"], done: true, doneAt: now }),
  ];
}

export function counterFloor(now: number): Floor {
  const counter: Table = {
    id: "counter", label: "Counter", shape: "counter", capacity: 8, state: "eating",
    seatedAt: now - 34 * MIN, touchedAt: now - 1 * MIN, party: "8:00 seating",
    seats: counterSeats(now), orders: [], requests: [],
  };
  return {
    mode: "counter",
    venue: { name: "Sushi Kaito", kind: "Omakase", section: "Counter" },
    now,
    tables: [counter],
    menu: COUNTER_MENU,
    courses: COUNTER_COURSES,
    // Course 3 (kinmedai) is being eaten; hotate (scallop) is next, and seat 3 cannot have shellfish.
    course: 2,
    courseAt: now - 4 * MIN,
    reservations: [],
    alerts: [],
    acked: [],
    kitchen: [],
    channels: COUNTER_CHANNELS,
    messages: [],
    notes: [],
    seq: 100,
  };
}

export function sampleFloor(mode: Mode, now: number): Floor {
  return mode === "counter" ? counterFloor(now) : dinerFloor(now);
}

/** What happens on its own in the sample, `at` ms after it starts. */
export interface ScriptStep {
  at: number;
  action: Action;
}

export const DINER_SCRIPT: ScriptStep[] = [
  { at: 9_000, action: { type: "up", table: "2" } },
  // The POS sends a ticket someone else rang in: seat 2 at table 4 has a severe shellfish allergy.
  { at: 16_000, action: { type: "order", table: "4", seat: 2, dish: "chowder" } },
  { at: 20_000, action: { type: "request", table: "7", kind: "refill" } },
  { at: 34_000, action: { type: "kitchen", table: "4", text: "Grill: salmon 4 min" } },
  { at: 48_000, action: { type: "up", table: "4" } },
  { at: 62_000, action: { type: "out", dish: "pie" } },
  { at: 75_000, action: { type: "request", table: "1", kind: "check" } },
];

export const COUNTER_SCRIPT: ScriptStep[] = [
  { at: 8_000, action: { type: "seat-done", seat: 3 } },
  { at: 30_000, action: { type: "kitchen", text: "Back: uni is the last tray tonight" } },
];

export function sampleScript(mode: Mode): ScriptStep[] {
  return mode === "counter" ? COUNTER_SCRIPT : DINER_SCRIPT;
}
