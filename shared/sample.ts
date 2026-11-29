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

const DINER_MENU: Dish[] = [
  { id: "coffee", name: "Bottomless coffee", short: "Coffee", allergens: [], station: "bar", section: "drinks", description: "House drip coffee, refills included.", pairing: "Try it with pecan pie.", tip: "Ask how they take it before bringing cream." },
  { id: "shake", name: "Vanilla milkshake", short: "Shake", allergens: ["dairy"], station: "bar", section: "drinks", subs: { dairy: "lemonade" }, description: "Hand-spun vanilla ice cream and whole milk.", pairing: "Classic with a cheeseburger.", tip: "Offer a straw and mention the dairy." },
  { id: "lemonade", name: "Fresh lemonade", short: "Lemonade", allergens: [], station: "bar", section: "drinks", description: "Fresh lemon juice, simple syrup and ice.", pairing: "Bright alongside Buffalo wings.", tip: "Offer a refill before the main arrives." },
  { id: "chowder", name: "New England clam chowder", short: "Clam chowder", allergens: ["shellfish", "dairy", "gluten"], station: "cold", section: "starters", subs: { shellfish: "tomato-soup", dairy: "tomato-soup" }, description: "Creamy clam soup with diced potatoes.", pairing: "Coffee and a side salad make it lunch.", tip: "Mollusks are shellfish too. Check the stock." },
  { id: "tomato-soup", name: "Roast tomato soup", short: "Tomato soup", allergens: [], station: "cold", section: "starters", description: "Roasted tomatoes blended with vegetable stock.", pairing: "Offer it with the lettuce-wrap burger.", tip: "Check the garnish before calling it dairy-free." },
  { id: "wings", name: "Buffalo wings", short: "Wings", allergens: ["dairy"], station: "fry", section: "starters", description: "Crisp wings tossed in Buffalo hot sauce and butter.", pairing: "Try them with lemonade.", tip: "Check the shared fryer before an allergy order." },
  { id: "satay", name: "Chicken satay, peanut sauce", short: "Satay", allergens: ["peanut", "soy"], station: "grill", section: "starters", subs: { peanut: "wings" }, description: "Grilled chicken skewers with soy marinade and peanut dip.", pairing: "Pair with fresh lemonade.", tip: "Removing the dip after plating is not a swap." },
  { id: "burger", name: "Classic cheeseburger", short: "Cheeseburger", allergens: ["dairy", "gluten", "sesame"], station: "grill", section: "mains", subs: { gluten: "burger-gf", sesame: "burger-gf" }, description: "Griddled beef, American cheese and a toasted sesame bun.", pairing: "Offer fries and a vanilla shake.", tip: "Use a fresh prep area for a bun substitution." },
  { id: "burger-gf", name: "Cheeseburger, lettuce wrap", short: "Burger, lettuce wrap", allergens: ["dairy"], station: "grill", section: "mains", description: "The cheeseburger wrapped in crisp lettuce.", pairing: "Offer tomato soup instead of fries.", tip: "Verify shared grill and prep surfaces first." },
  { id: "shrimp", name: "Shrimp po'boy", short: "Shrimp po'boy", allergens: ["shellfish", "gluten", "egg"], station: "fry", section: "mains", subs: { shellfish: "chicken-sand" }, description: "Fried shrimp, lettuce and remoulade on French bread.", pairing: "Offer fries and fresh lemonade.", tip: "Ask the kitchen about shared fryer oil." },
  { id: "chicken-sand", name: "Fried chicken sandwich", short: "Chicken sandwich", allergens: ["gluten", "egg", "dairy"], station: "fry", section: "mains", description: "Buttermilk fried chicken, pickles and mayo.", pairing: "Pair with fries or lemonade.", tip: "Check which other foods share the fryer." },
  { id: "pancakes", name: "Buttermilk pancakes", short: "Pancakes", allergens: ["gluten", "dairy", "egg"], station: "grill", section: "mains", description: "Buttermilk stack with butter and maple syrup.", pairing: "Offer a side of eggs or house coffee.", tip: "Bring syrup on the side for sharing." },
  { id: "salmon", name: "Grilled salmon plate", short: "Salmon", allergens: ["fish"], station: "grill", section: "mains", subs: { fish: "steak" }, description: "Grilled salmon with lemon and seasonal vegetables.", pairing: "Try fresh lemonade for a bright pairing.", tip: "Check the garnish and confirm the grill setup." },
  { id: "steak", name: "Steak and eggs", short: "Steak & eggs", allergens: ["egg"], station: "grill", section: "mains", description: "Griddled steak with two eggs cooked to order.", pairing: "Offer coffee and a side of fries.", tip: "Ask how they want the steak and the eggs." },
  { id: "fries", name: "Fries", short: "Fries", allergens: [], station: "fry", section: "sides", description: "Crisp golden potatoes, lightly salted.", pairing: "Add to a burger or sandwich.", tip: "No listed ingredients are not a fryer clearance." },
  { id: "pie", name: "Pecan pie", short: "Pecan pie", allergens: ["treenut", "gluten", "dairy", "egg"], station: "pastry", section: "dessert", subs: { treenut: "sundae" }, description: "Pecan and brown sugar filling in a flaky crust.", pairing: "Offer warm pie with hot coffee.", tip: "Point out the pecans when recommending it." },
  { id: "sundae", name: "Hot fudge sundae", short: "Sundae", allergens: ["dairy"], station: "pastry", section: "dessert", description: "Vanilla ice cream topped with hot fudge.", pairing: "Try it with a cup of coffee.", tip: "Check toppings and scoop cross-contact." },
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
  { id: "bar", name: "Bar", icon: "bar", aliases: ["bartender", "drinks"], quick: ["On it", "Thanks"] },
  { id: "manager", name: "Manager", icon: "manager", aliases: ["management", "the manager", "floor manager", "gm"], quick: ["On my way", "Yes", "No"] },
  { id: "host", name: "Host", icon: "host", aliases: ["host stand", "hostess", "front", "front door"], quick: ["Seat them", "5 min", "Thanks"] },
];

/** The omakase counter's team chats. */
export const COUNTER_CHANNELS: Channel[] = [
  { id: "kitchen", name: "Back kitchen", icon: "chef", aliases: ["kitchen", "back", "the back", "prep"], quick: ["On it", "2 min", "Thanks"] },
  { id: "front", name: "Front of house", icon: "host", aliases: ["front", "hall", "host", "floor", "service"], quick: ["On it", "Thanks"] },
  { id: "manager", name: "Manager", icon: "manager", aliases: ["management", "the manager", "okami", "owner"], quick: ["Yes", "No", "Later"] },
  { id: "sake", name: "Sake", icon: "bar", aliases: ["sommelier", "drinks", "bar"], quick: ["On it", "Thanks"] },
];

/** A hotel's team chats: what a front-of-house or guest-services wearer messages. */
export const HOTEL_CHANNELS: Channel[] = [
  { id: "frontdesk", name: "Front desk", icon: "frontdesk", aliases: ["front desk", "reception", "the desk", "desk"], quick: ["On it", "Done", "5 min"] },
  { id: "housekeeping", name: "Housekeeping", icon: "housekeeping", aliases: ["house keeping", "rooms", "room service"], quick: ["On it", "Done", "10 min"] },
  { id: "concierge", name: "Concierge", icon: "concierge", aliases: ["the concierge", "bell desk", "bell"], quick: ["On it", "Booked", "Thanks"] },
  { id: "maintenance", name: "Maintenance", icon: "maintenance", aliases: ["engineering", "facilities", "repairs"], quick: ["On my way", "Fixed", "Later"] },
  { id: "manager", name: "Management", icon: "manager", aliases: ["management", "the manager", "duty manager", "gm"], quick: ["Yes", "No", "On my way"] },
];

const KNOWN_CHANNELS: Channel[] = [...COUNTER_CHANNELS, ...DINER_CHANNELS, ...HOTEL_CHANNELS];

/**
 * Add the team chats a venue configured (for example the Telegram groups on the server) to a floor.
 * Channels the floor already has keep their own names; a known id brings its usual name, icon and
 * aliases; any other id becomes a plain chat named after it ("spa" is "Spa").
 */
export function withChannels(floor: Floor, ids: Iterable<string>): Floor {
  const channels = [...floor.channels];
  for (const id of ids) {
    if (channels.some((channel) => channel.id === id)) continue;
    const known = KNOWN_CHANNELS.find((channel) => channel.id === id);
    const name = id.replace(/[-_]+/g, " ").replace(/^./, (letter) => letter.toUpperCase());
    channels.push(known ?? { id, name, icon: "chat", quick: ["On it", "Thanks"] });
  }
  return channels.length === floor.channels.length ? floor : { ...floor, channels };
}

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

const COUNTER_MENU: Dish[] = [
  { id: "sakizuke", name: "Sakizuke: ankimo, ponzu jelly", short: "Ankimo", allergens: ["fish", "soy", "gluten"], station: "cold", section: "course", say: "Monkfish liver, ponzu jelly", subs: { gluten: "sakizuke-gf", fish: "sakizuke-veg" }, romaji: "Ankimo", origin: "Ibaraki coast", season: "Winter", prep: "Steam rolled monkfish liver; cut chilled.", serve: "Small dish with a dab of ponzu jelly.", tip: "Lead with one mild, rich bite." },
  { id: "sakizuke-gf", name: "Ankimo, tamari jelly", short: "Ankimo (tamari)", allergens: ["fish", "soy"], station: "cold", section: "course", say: "Monkfish liver, tamari jelly", romaji: "Ankimo tamari", origin: "Ibaraki coast", season: "Winter", prep: "Steam and chill; plate with verified tamari jelly.", serve: "Serve with a separate spoon.", tip: "Check the tamari label and prep area." },
  { id: "sakizuke-veg", name: "Goma-dofu", short: "Goma-dofu", allergens: ["sesame"], station: "cold", section: "course", say: "Sesame tofu, wasabi", romaji: "Goma-dofu", origin: "Kaito kitchen", season: "Year-round", prep: "Set ground sesame with kuzu starch.", serve: "Serve chilled with wasabi.", tip: "No soy in this recipe; contains sesame." },
  { id: "hirame", name: "Hirame, kombu-cured", short: "Hirame", allergens: ["fish"], station: "sushi", section: "course", say: "Fluke, cured in kombu", romaji: "Hirame kobujime", origin: "Chiba coast", season: "Cool months", prep: "Rest fluke between kombu sheets.", serve: "Thin slice on light shari; serve as shaped.", tip: "Kombu firms the fish and adds depth." },
  { id: "kinmedai", name: "Kinmedai aburi", short: "Kinmedai", allergens: ["fish"], station: "sushi", section: "course", say: "Golden-eye snapper, seared, yuzu salt", romaji: "Kinmedai aburi", origin: "Choshi, Chiba", season: "Late fall to winter", prep: "Quickly torch the skin side.", serve: "Set down warm, with yuzu salt.", tip: "Explain the skin is seared, not the center." },
  { id: "hotate", name: "Hotate, sudachi", short: "Hotate", allergens: ["shellfish"], station: "sushi", section: "course", say: "Hokkaido scallop, sudachi", subs: { shellfish: "kanpachi" }, romaji: "Hotate", origin: "Hokkaido", season: "Late fall seating", prep: "Butterfly the scallop for an even bite.", serve: "Place on shari; finish with sudachi.", tip: "Check every seat's swap before plating." },
  { id: "kanpachi", name: "Kanpachi", short: "Kanpachi", allergens: ["fish"], station: "sushi", section: "course", say: "Amberjack, a little ginger", romaji: "Kanpachi", origin: "Kagoshima", season: "Autumn seating", prep: "Slice amberjack across the grain.", serve: "Top with a little grated ginger.", tip: "Use separate tools for the scallop swap." },
  { id: "chawanmushi", name: "Chawanmushi, crab", short: "Chawanmushi", allergens: ["egg", "shellfish", "soy"], station: "cold", section: "course", say: "Egg custard, snow crab", subs: { shellfish: "chawanmushi-plain", egg: "suimono" }, romaji: "Kani chawanmushi", origin: "Crab from Tottori", season: "Winter", prep: "Strain egg and kombu broth; steam gently.", serve: "Warm cup with a spoon. Mention the crab.", tip: "Keep the steam gentle for a silky custard." },
  { id: "chawanmushi-plain", name: "Chawanmushi, ginkgo", short: "Chawanmushi (ginkgo)", allergens: ["egg", "soy"], station: "cold", section: "course", say: "Egg custard, ginkgo", romaji: "Ginnan chawanmushi", origin: "Kaito kitchen", season: "Autumn and winter", prep: "Steam with kombu stock and ginkgo.", serve: "Offer it warm with a clean spoon.", tip: "Verify it's from the separate crab-free batch." },
  { id: "suimono", name: "Suimono", short: "Suimono", allergens: ["fish"], station: "cold", section: "course", say: "Clear dashi, mitsuba", romaji: "Suimono", origin: "Kaito kitchen", season: "Year-round", prep: "Steep kombu and bonito for clear dashi.", serve: "Serve warm, topped with mitsuba.", tip: "Mention the bonito when asked about fish." },
  { id: "akami", name: "Akami zuke", short: "Akami", allergens: ["fish", "soy", "gluten"], station: "sushi", section: "course", say: "Lean tuna, soy-marinated", subs: { gluten: "akami-gf" }, romaji: "Akami zuke", origin: "Tuna landed in Oma", season: "Late fall to winter", prep: "Marinate lean tuna briefly in shoyu.", serve: "Blot lightly, then shape on shari.", tip: "Tell guests it's already seasoned." },
  { id: "akami-gf", name: "Akami, tamari zuke", short: "Akami (tamari)", allergens: ["fish", "soy"], station: "sushi", section: "course", say: "Lean tuna, tamari-marinated", romaji: "Akami tamari zuke", origin: "Tuna landed in Oma", season: "Late fall to winter", prep: "Marinate in verified wheat-free tamari.", serve: "Use a separate brush and board.", tip: "Do not assume all tamari is wheat-free." },
  { id: "chutoro", name: "Chutoro", short: "Chutoro", allergens: ["fish"], station: "sushi", section: "course", say: "Medium-fat tuna", romaji: "Chutoro", origin: "Tuna landed in Oma", season: "Late fall to winter", prep: "Slice across the grain of the belly.", serve: "Serve with fresh wasabi on warm shari.", tip: "Let the fat soften just before serving." },
  { id: "kohada", name: "Kohada", short: "Kohada", allergens: ["fish"], station: "sushi", section: "course", say: "Gizzard shad, vinegar-cured", romaji: "Kohada sujime", origin: "Tokyo Bay", season: "Autumn seating", prep: "Salt, rinse and cure in rice vinegar.", serve: "Lay skin up to show the silver.", tip: "Vinegar resets the palate after rich tuna." },
  { id: "ebi", name: "Kuruma ebi", short: "Ebi", allergens: ["shellfish"], station: "sushi", section: "course", say: "Tiger prawn, just poached", subs: { shellfish: "aji" }, romaji: "Kuruma ebi", origin: "Amakusa, Kumamoto", season: "Late fall seating", prep: "Skewer straight and poach in the shell.", serve: "Peel, butterfly and serve warm.", tip: "Check shellfish holds before peeling." },
  { id: "aji", name: "Aji", short: "Aji", allergens: ["fish"], station: "sushi", section: "course", say: "Horse mackerel, scallion, ginger", romaji: "Aji", origin: "Nagasaki coast", season: "Traditionally summer", prep: "Pin-bone, skin and slice horse mackerel.", serve: "Finish with scallion and ginger.", tip: "Reset the board before making a swap." },
  { id: "uni", name: "Uni, Hokkaido", short: "Uni", allergens: ["shellfish"], station: "sushi", section: "course", say: "Sea urchin from Hokkaido", subs: { shellfish: "ikura" }, romaji: "Uni gunkan", origin: "Hokkaido", season: "Late fall lot", prep: "Drain and lift the lobes gently.", serve: "Spoon into crisp nori just before serving.", tip: "Nori softens fast once it touches rice." },
  { id: "ikura", name: "Ikura", short: "Ikura", allergens: ["fish"], station: "sushi", section: "course", say: "Salmon roe, house-cured", romaji: "Ikura gunkan", origin: "Hokkaido", season: "Autumn", prep: "Separate salmon roe and cure lightly.", serve: "Spoon onto shari in a nori cup.", tip: "Build it last so the nori stays crisp." },
  { id: "anago", name: "Anago, tsume", short: "Anago", allergens: ["fish", "soy", "gluten"], station: "sushi", section: "course", say: "Sea eel, sweet tsume glaze", romaji: "Anago", origin: "Tokyo Bay", season: "Traditionally summer", prep: "Simmer conger until tender; brush tsume.", serve: "Serve warm with a light glaze.", tip: "Give the delicate flesh a light touch." },
  { id: "tamago", name: "Tamago", short: "Tamago", allergens: ["egg", "fish"], station: "sushi", section: "course", say: "Sweet omelette, shrimp-free", romaji: "Tamago", origin: "Kaito kitchen", season: "Year-round", prep: "Set the dashi omelette in layers.", serve: "Cut a small piece; serve at room temp.", tip: "Confirm the dashi before describing it." },
  { id: "miso", name: "Akadashi", short: "Akadashi", allergens: ["soy", "fish"], station: "cold", section: "course", say: "Red miso soup", romaji: "Akadashi", origin: "Miso from Aichi", season: "Year-round", prep: "Whisk red miso into hot dashi, off boil.", serve: "Serve warm in a small lidded bowl.", tip: "Avoid boiling once the miso is mixed." },
  { id: "dessert", name: "Hojicha panna cotta", short: "Hojicha", allergens: ["dairy"], station: "pastry", section: "course", say: "Roasted tea panna cotta", subs: { dairy: "melon" }, romaji: "Hojicha panna cotta", origin: "Tea from Kyoto", season: "Year-round", prep: "Infuse cream with roasted green tea; set.", serve: "Serve chilled with a small spoon.", tip: "Offer the melon swap for dairy avoids." },
  { id: "melon", name: "Shizuoka melon", short: "Melon", allergens: [], station: "pastry", section: "course", say: "Crown melon", romaji: "Musk melon", origin: "Shizuoka", season: "Year-round greenhouse", prep: "Cut ripe melon with a clean knife.", serve: "Serve cool with a small fork.", tip: "Keep the dairy-free plate separate." },
];

const COUNTER_COURSES: Course[] = [
  "sakizuke", "hirame", "kinmedai", "hotate", "chawanmushi", "akami", "chutoro", "kohada",
  "ebi", "uni", "anago", "tamago", "miso", "dessert",
].map((dish, index) => ({ id: `c${index + 1}`, dish, targetMinutes: [5, 4, 4, 4, 6, 4, 4, 4, 4, 4, 5, 3, 5, 8][index] }));

function counterSeats(now: number): Seat[] {
  return [
    seat(1, { name: "Mr. Tanaka", tags: ["regular", "vip"], prefs: ["Light wasabi", "Juyondai sake"], visits: 7, lastVisit: "Oct 12", favorite: "Chutoro", language: "Japanese", pace: "fast", done: true, doneAt: now - 1 * MIN }),
    seat(2, { name: "Mrs. Tanaka", tags: ["regular"], prefs: ["Less rice"], visits: 7, lastVisit: "Oct 12", favorite: "Anago", done: true, doneAt: now - 1 * MIN }),
    seat(3, { name: "Ms. Chen", prefs: ["Less rice", "Light wasabi"], visits: 1, language: "English", restrictions: [{ allergen: "shellfish", severity: "severe" }], tags: ["first"], notes: [] }),
    seat(4, { name: "Mr. Moreau", tags: ["anniversary"], notes: ["proposing at dessert, candle"], done: true, doneAt: now - 2 * MIN }),
    seat(5, { name: "Ms. Laurent", tags: ["anniversary"], restrictions: [{ allergen: "dairy", severity: "avoid" }], notes: [], done: true, doneAt: now - 2 * MIN }),
    seat(6, { name: "Mr. Silva", restrictions: [{ allergen: "gluten", severity: "severe" }], notes: ["celiac: tamari only"], pace: "slow", swaps: { c1: "sakizuke-gf" } }),
    seat(7, { name: "Dr. Iyer", hand: "left", prefs: ["Junmai sake"], visits: 3, lastVisit: "Sep 21", favorite: "Kohada", done: true, doneAt: now }),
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
interface ScriptStep {
  at: number;
  action: Action;
}

const DINER_SCRIPT: ScriptStep[] = [
  { at: 9_000, action: { type: "up", table: "2" } },
  // The POS sends a ticket someone else rang in: seat 2 at table 4 has a severe shellfish allergy.
  { at: 16_000, action: { type: "order", table: "4", seat: 2, dish: "chowder" } },
  { at: 20_000, action: { type: "request", table: "7", kind: "refill" } },
  { at: 24_000, action: { type: "inbox", channel: "host", text: "Park party is early, 5 min", from: "Ava" } },
  { at: 34_000, action: { type: "inbox", channel: "kitchen", table: "4", text: "Salmon 4 min", from: "Luis" } },
  { at: 48_000, action: { type: "up", table: "4" } },
  { at: 55_000, action: { type: "inbox", channel: "manager", text: "I can cover table 7 while you run food.", from: "Bea" } },
  { at: 62_000, action: { type: "out", dish: "pie" } },
  { at: 75_000, action: { type: "request", table: "1", kind: "check" } },
];

const COUNTER_SCRIPT: ScriptStep[] = [
  { at: 8_000, action: { type: "seat-done", seat: 3 } },
  { at: 12_000, action: { type: "inbox", channel: "kitchen", from: "Ken", text: "Uni tray 2 arrives 8:15" } },
  { at: 24_000, action: { type: "inbox", channel: "manager", from: "Aya", text: "Walk-in for 2 at 8:30, can we fit them?" } },
  { at: 38_000, action: { type: "inbox", channel: "sake", from: "Nao", table: "counter", seat: 4, text: "Seat 4's next pour is Juyondai" } },
];

export function sampleScript(mode: Mode): ScriptStep[] {
  return mode === "counter" ? COUNTER_SCRIPT : DINER_SCRIPT;
}

/** Fictional, normalized training scenario; no live booking connection. */
export function waiterFloor(now: number, variation: "first-shift" | "regular" | "walk-in" | "busy-service" = "first-shift"): Floor {
  const floor = dinerFloor(now);
  const table = (id: string, extra: Partial<Table> = {}): Table => ({
    id, label: id, shape: "square", capacity: 4, state: "open", seats: [], orders: [], requests: [], ...extra,
  });
  floor.venue = { name: "Harbor Table", kind: "Neighbourhood bistro, Yokohama", section: "Floor" };
  floor.tables = [
    table("1", { state: "seated", seatedAt: now, touchedAt: now, seats: seats(2) }),
    table("2", { state: "seated", party: "Sato", seatedAt: now, touchedAt: now, seats: [seat(1, { name: "Emi Sato", tags: ["regular"], prefs: ["Coffee black"], notes: ["Booking snapshot: returning guest; previously recorded coffee black. Confirm it still applies.", "Host confirmed seat: Emi Sato, seat 1."] }), seat(2)] }),
    table("3", { state: "seated", party: "Walk-in", seatedAt: now, touchedAt: now, seats: [seat(1, { notes: ["Not recorded: guest identity, preferences and allergies; ask the guest."] }), seat(2)] }),
    table("4", { state: "seated", party: "Rivera", seatedAt: now, touchedAt: now, seats: [seat(1), seat(2, { name: "Dana Rivera", restrictions: [{ allergen: "shellfish", severity: "avoid" }], notes: ["Booking snapshot: guest reported a shellfish restriction; confirm details with Dana and kitchen.", "Host confirmed seat: Dana Rivera, seat 2.", "Before this shift: preferences and prior visits not recorded."] })] }),
    table("5", { state: "seated", party: "Park", seatedAt: now, touchedAt: now, seats: [seat(1, { tags: ["anniversary"], notes: ["Booking snapshot: anniversary celebration."] }), seat(2)] }),
    table("6"), table("7"), table("8"),
  ];
  floor.reservations = [];
  floor.channels = [
    { id: "kitchen", name: "Kitchen / Ken", icon: "chef", aliases: ["kitchen", "ken", "the pass"], quick: ["On it", "2 min", "Thanks"] },
    { id: "bar", name: "Bar / Jun", icon: "bar", aliases: ["bar", "jun", "drinks"], quick: ["On it", "Thanks"] },
    { id: "host", name: "Floor lead / Mei", icon: "host", aliases: ["floor lead", "lead", "mei", "host"], quick: ["On it", "Thanks"] },
    { id: "manager", name: "Shift lead / Mei", icon: "manager", aliases: ["manager", "management", "shift lead"], quick: ["On my way", "Thanks"] },
  ];
  if (variation === "busy-service") {
    const t = floor.tables[0]!;
    t.state = "ordered";
    t.orders = [{ id: "busy-order-1", dish: "burger", seat: 1, status: "firing", at: now }];
    floor.tables[4]!.requests = [{ id: "busy-request-5", kind: "refill", at: now }];
  }
  return floor;
}

/** Timed simulated messages and requests; busy food-up belongs to an existing ticket. */
export function waiterScript(variation: "first-shift" | "regular" | "walk-in" | "busy-service" = "first-shift"): ScriptStep[] {
  const focus = variation === "regular" ? "2" : variation === "walk-in" ? "3" : "4";
  const reminder = variation === "regular" ? "Table 2 is a returning guest; confirm their recorded preference." : variation === "walk-in" ? "Table 3 walked in; ask about preferences and dietary needs." : "Welcome, Aya. Check in with the Rivera party at table 4.";
  const steps: ScriptStep[] = [
    { at: 5_000, action: { type: "inbox", channel: "host", from: "Mei", table: focus, text: reminder } },
    { at: 60_000, action: { type: "request", table: focus, kind: "water" } },
  ];
  if (variation === "busy-service") steps.push({ at: 90_000, action: { type: "up", table: "1", dish: "burger" } });
  return steps;
}
