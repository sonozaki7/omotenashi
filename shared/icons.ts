// One icon set for every Omotenashi surface: the glasses (image containers, gray on black), the website
// simulator, the phone page. Line icons on a 24 x 24 grid, 2 px stroke, round caps. Pure data.
//
// The rule, kept from Pinpoint: chrome is icons and numbers (table state, what a guest needs, which
// allergen, which gesture does what). Content stays words (dish names, a guest's name, what you said).
// A server learns the set in one shift and it means the same thing on the glasses, the phone and the site.

import type { AlertKind, AllergenId, GuestTag, RequestKind, TableState } from "./contract.js";

/** A path is stroked; a path starting with `*` is filled. */
type IconShape = string;

const CIRCLE = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z";
const BUBBLE = "M5 4h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2h-6.5L8 20.5V17H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z";
const dot = (x: number, y: number, r = 1.2) =>
  `*M${x} ${y}m-${r} 0a${r} ${r} 0 1 0 ${2 * r} 0 ${r} ${r} 0 1 0-${2 * r} 0`;

export const ICON_SHAPES = {
  // --- Table states, left to right through a meal.
  table: ["M3.5 8.5h17", "M6 8.5V20", "M18 8.5V20", "M6 13.5h12"],
  guests: ["M9 11a3.2 3.2 0 1 0 0-6.4A3.2 3.2 0 0 0 9 11z", "M2.8 20a6.2 6.2 0 0 1 12.4 0", "M15.5 4.8a3.2 3.2 0 0 1 0 6", "M18 14.2a6.2 6.2 0 0 1 3.2 5.8"],
  guest: ["M12 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z", "M5 20.5a7 7 0 0 1 14 0"],
  ordered: ["M6 4h12v17H6z", "M9 9h6", "M9 13h6", "M9 17h3", "M9 2.5v3", "M15 2.5v3"],
  eating: ["M5 3v5a2 2 0 0 0 4 0V3", "M7 3v18", "M17 21V3c-2 1.5-3.2 4-3.2 7v3H17"],
  bill: ["M6 3h12v18l-2-1.4-2 1.4-2-1.4-2 1.4-2-1.4-2 1.4z", "M9 8h6", "M9 12h6", "M9 16h3"],
  paid: ["M3 6h18v12H3z", "M3 10h18", "M6.5 14.5h4"],
  dirty: ["M14.5 2.5 11 11", "M5 11h11l1.5 10h-14z", "M8.5 15v6", "M12.5 15v6"],

  // --- What wants you.
  cloche: ["M2.5 18.5h19", "M4.5 18.5a7.5 7.5 0 0 1 15 0", "M12 11V8.5", "M10.3 8.5h3.4", "M7.5 15a4.5 4.5 0 0 1 3-2.6"],
  hand: [
    "M8 12V6a1.5 1.5 0 0 1 3 0v5",
    "M11 11V4.5a1.5 1.5 0 0 1 3 0V11",
    "M14 11V6a1.5 1.5 0 0 1 3 0v7a7 7 0 0 1-7 7h-.5A6.5 6.5 0 0 1 5 17l-1.8-3.2a1.4 1.4 0 0 1 2.4-1.4L8 15",
  ],
  water: ["M6 3.5h12l-1.6 17H7.6z", "M6.7 9h10.6"],
  cup: ["M4 9h12v6a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z", "M16 11h1.5a2.5 2.5 0 0 1 0 5H16", "M8 3.5v2.5", "M12 3.5v2.5"],
  box: ["M4 8l8-4 8 4v9l-8 4-8-4z", "M4 8l8 4 8-4", "M12 12v9"],
  napkin: ["M5 4h14v16H5z", "M5 4l14 16"],
  door: ["M5 21V4h10v17", "M15 6h4v15", "M2.5 21h19", dot(12, 13)],
  clock: [CIRCLE, "M12 7.5V12l3 1.8"],
  fire: ["M12 21a6.5 6.5 0 0 0 6.5-6.5c0-4.3-3.2-6.4-4.3-10.5-2.1 2.1-3.2 4.3-3.2 6.4-1-1-1.6-2.1-1.6-3.2C7.4 10 5.5 12.5 5.5 14.5A6.5 6.5 0 0 0 12 21z"],
  alert: ["M12 3.8 21.5 20H2.5z", "M12 10v4.2", "M12 17.2h.01"],
  out: [CIRCLE, "M5.6 5.6l12.8 12.8"],
  chef: ["M7 14.5h10V20H7z", "M7 14.5a4 4 0 0 1-1.2-7.8A4.6 4.6 0 0 1 12 4a4.6 4.6 0 0 1 6.2 2.7A4 4 0 0 1 17 14.5", "M7 17.5h10"],
  nigiri: ["M5 13.5h14a2 2 0 0 1 2 2v1.5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-1.5a2 2 0 0 1 2-2z", "M2.5 13c1.8-4 5.6-6 10-5.6 4.2.4 7.4 2.5 9 5.6", "M8 9.4l1.4 3.6", "M12.5 8.1l.8 4.9", "M17 9.4l-.6 3.6"],
  seat: ["M7 7.5a5 2.5 0 0 0 10 0 5 2.5 0 0 0-10 0z", "M12 10v10", "M8 20.5h8"],
  pace: ["M4 18a8 8 0 1 1 16 0", "M12 18l4-5.5", dot(12, 18, 1.4)],

  // --- Guests.
  vip: ["M12 3l2.6 5.6 6.1.7-4.5 4.2 1.2 6L12 16.5 6.6 19.5l1.2-6-4.5-4.2 6.1-.7z"],
  birthday: ["M4 20.5h16", "M5 20.5v-7h14v7", "M5 16.5c2 1.2 3.5 1.2 5 0s3.5-1.2 5 0 3 1.2 4 0", "M12 13.5V10", "*M12 4.5c1.1 1.1 1.1 2.4 0 3.3-1.1-.9-1.1-2.2 0-3.3z"],
  anniversary: ["M12 20s-7.5-4.5-7.5-10A4.5 4.5 0 0 1 12 7.5 4.5 4.5 0 0 1 19.5 10c0 5.5-7.5 10-7.5 10z"],
  kid: ["M12 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z", "M7 13l5-1 5 1", "M12 12v4.5", "M9.5 21l2.5-4.5 2.5 4.5"],
  accessible: [dot(10, 4.5, 1.6), "M10 8v6h6l2 5", "M13 18.5a5 5 0 1 1-6.5-6.5"],
  regular: ["M3 11l9-7 9 7", "M5 9.5V20h14V9.5", "M10 20v-5h4v5"],
  first: ["M12 21v-9", "M12 12c0-4 3-6 7-6 0 4-3 6-7 6z", "M12 14.5c0-3-2-5-6-5 0 3 2 5 6 5z"],
  rush: ["M13 2 4 14h7l-1 8 9-12h-7z"],
  note: [BUBBLE, "M7.5 9h9", "M7.5 12.5h5.5"],

  // --- Allergens. Drawn big enough to tell apart at 20 px; a severe one is drawn inverted in a tile.
  peanut: ["M12 2.8a4 4 0 0 1 4 4c0 1.7-1.1 2.6-1.1 3.7s1.6 2.1 1.6 3.8a4.5 4.5 0 0 1-9 0c0-1.7 1.6-2.7 1.6-3.8S8 8.5 8 6.8a4 4 0 0 1 4-4z", dot(11, 7, 0.9), dot(13, 15, 0.9)],
  treenut: ["M4.5 10.5c0-3 3.4-5 7.5-5s7.5 2 7.5 5z", "M6.5 10.5V12a5.5 7.5 0 0 0 11 0v-1.5", "M12 5.5V3"],
  shellfish: ["M16.5 5.5C10.5 4 4.5 7.8 4.5 13.2c0 3.5 2.6 6.3 6.3 6.3", "M16.5 9.6c-3.9-.9-7.7 1.4-7.7 4.3 0 1.6 1 2.8 2.6 3.1", "M16.5 5.5v4.1", "M16.5 5.5 21 3", "M16.5 7.4 21.5 7", "M7.6 9.6l2.4 2.1", "M5.4 13.4h3.4", "M6.6 17.4l2.6-1.5", "M10.8 19.5l-2.6 2.2", "M10.8 19.5l1.4 2.4"],
  fish: ["M2.5 12c3-4.5 9-6 13.5-2l4-3v10l-4-3c-4.5 4-10.5 2.5-13.5-2z", dot(7.5, 11, 1.1)],
  dairy: ["M8 3h8v3l2 3v12H6V9l2-3z", "M6 9h12", "M8 6h8", "M9.5 14h5"],
  egg: ["M12 3c3.6 0 6.5 5.6 6.5 10.2a6.5 6.5 0 0 1-13 0C5.5 8.6 8.4 3 12 3z"],
  gluten: ["M12 21.5V7", "M12 9.5c-2.6 0-4.2-1.6-4.2-4.2 2.6 0 4.2 1.6 4.2 4.2z", "M12 9.5c2.6 0 4.2-1.6 4.2-4.2-2.6 0-4.2 1.6-4.2 4.2z", "M12 15c-2.6 0-4.2-1.6-4.2-4.2 2.6 0 4.2 1.6 4.2 4.2z", "M12 15c2.6 0 4.2-1.6 4.2-4.2-2.6 0-4.2 1.6-4.2 4.2z"],
  soy: ["M4.5 18.5c-2-2 0-6.2 4.2-9.4 4.2-3.2 9.3-5 11-3.2 1.8 1.8-.4 6.2-4.6 9.4-4.2 3.2-8.6 5.2-10.6 3.2z", dot(8.6, 14.6, 1.5), dot(12, 12, 1.5), dot(15.4, 9.4, 1.5)],
  sesame: ["M7.5 4.5c1.7 1.6 1.7 4.4 0 6-1.7-1.6-1.7-4.4 0-6z", "M16 6c1.7 1.6 1.7 4.4 0 6-1.7-1.6-1.7-4.4 0-6z", "M11.5 13c1.7 1.6 1.7 4.4 0 6-1.7-1.6-1.7-4.4 0-6z"],
  alcohol: ["M7 3h10l-.5 5a4.5 4.5 0 0 1-9 0z", "M7.2 6.5h9.6", "M12 12.5V20", "M8.5 20.5h7"],

  // --- Ring gestures and what they do. Always shown as a pair: [gesture][result].
  tap: ["M12 5.5a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z", dot(12, 12, 2)],
  double: ["M7.5 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", "M16.5 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8z", dot(7.5, 12), dot(16.5, 12)],
  hold: ["M12 3.5a8.5 8.5 0 0 1 8.5 8.5", "M12 20.5A8.5 8.5 0 0 1 3.5 12", dot(12, 12, 4.4)],
  swipe: ["M12 4v16", "M8 8l4-4 4 4", "M8 16l4 4 4-4"],
  open: ["M5 12h14", "M13 6l6 6-6 6"],
  back: ["M19 12H5", "M11 6l-6 6 6 6"],
  mic: ["M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z", "M5.5 11.5a6.5 6.5 0 0 0 13 0", "M12 18v3"],
  check: ["M4.5 12.5l5 5 10-11"],
  checks: ["M2.5 12.5 7 17l7.5-9", "M11 16l1.2 1.2L21.5 7"],
  swap: ["M4 8.5h13", "M13.5 5l3.5 3.5-3.5 3.5", "M20 15.5H7", "M10.5 12 7 15.5l3.5 3.5"],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  next: ["M5 5l7 7-7 7", "M13 5l7 7-7 7"],
  up: ["M6 15l6-6 6 6"],
  down: ["M6 9l6 6 6-6"],
  ask: ["M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z", "M20 20l-4.9-4.9"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h10"],
  dot: [dot(12, 12, 2.4)],

  chat: [BUBBLE, dot(8, 10), dot(12, 10), dot(16, 10)],
  inbox: ["M3 13l3-8h12l3 8v6H3z", "M3 13h5l2 3h4l2-3h5"],
  coach: ["M9 17v-2a6 6 0 1 1 6 0v2z", "M10 21h4", "M12 2V1"],
  knife: ["M3 16 19 4c2.5 6-1 10-5 12H3z", "M3 16v4h7v-4"],
  origin: ["M12 21s7-7 7-12A7 7 0 1 0 5 9c0 5 7 12 7 12z", dot(12, 9, 2)],
  season: ["M4 19C2 10 10 5 21 3c-1 10-5 18-14 17z", "M4 21l12-12"],
  rice: ["M3 12h18a9 7 0 0 1-18 0z", "M8 21h8", "M6 12a6 6 0 0 1 12 0"],
  lefthand: ["M16 12V6a1.5 1.5 0 0 0-3 0v5", "M13 11V4.5a1.5 1.5 0 0 0-3 0V11", "M10 11V6a1.5 1.5 0 0 0-3 0v7a7 7 0 0 0 7 7h.5a6.5 6.5 0 0 0 5.5-3l1.8-3.2a1.4 1.4 0 0 0-2.4-1.4L16 15"],
  bar: ["M4 4h16l-8 9z", "M12 13v7", "M8 20h8", "M7 8h10"],
  manager: ["M4 7h16v13H4z", "M9 7V4h6v3", "M4 12l8 2 8-2"],
  host: ["M3 11h18v3H3z", "M6 14v7m12-7v7", "M7 10V4l10 2v5"],
  housekeeping: ["M3 5v15m18-2v2", "M3 17h18v-5H3z", "M6 12V8h5v4"],
  frontdesk: ["M3 17h18v3H3z", "M5 17a7 7 0 0 1 14 0", "M12 10V7", "M10 7h4"],
  concierge: ["M15 4a5 5 0 1 1-3.9 8.1L5 18v3H2v-5l7.1-7.1A5 5 0 0 1 15 4z", dot(16, 8)],
  maintenance: ["M20 4l-5 5 2 2 5-5c1 5-2 9-7 8l-7 7a3 3 0 0 1-4-4l7-7c-1-5 3-8 9-6z"],
  failed: [CIRCLE, "M8 8l8 8m0-8-8 8"],

  // --- Where things come from and go.
  telegram: ["M21 4 3 11.2l6.2 2.3 2.3 6.5 2.6-4.2 4.9 3.7z", "M9.2 13.5 21 4"],
  notion: ["M6 3.5h9.5L20 8v11.5a1 1 0 0 1-1 1H6a2 2 0 0 1-2-2v-13a2 2 0 0 1 2-2z", "M8.5 16.5v-9l7 9v-9"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3.5v4", "M16 3.5v4", dot(8.5, 14), dot(12, 14), dot(15.5, 14)],
  claude: ["M12 3v18", "M3 12h18", "M5.6 5.6l12.8 12.8", "M18.4 5.6 5.6 18.4"],
  sample: ["M9.5 3.5h5", "M10.5 3.5v6L5 19a1.5 1.5 0 0 0 1.3 2.2h11.4A1.5 1.5 0 0 0 19 19l-5.5-9.5v-6", "M7.5 15h9"],
  live: [dot(12, 12, 3), "M6.3 6.3a8 8 0 0 0 0 11.4", "M17.7 6.3a8 8 0 0 1 0 11.4"],
  offline: ["M7 18.5a4.5 4.5 0 0 1-.7-8.95 6 6 0 0 1 11.4 1.45 3.75 3.75 0 0 1-.45 7.5z", "M3.5 3.5l17 17"],
  words: ["M4 6h16", "M4 10h16", "M4 14h12", "M4 18h8"],
  gear: [CIRCLE, dot(12, 12, 3)],
} as const satisfies Record<string, readonly IconShape[]>;

export type IconId = keyof typeof ICON_SHAPES;

export function isIconId(value: string): value is IconId {
  return Object.prototype.hasOwnProperty.call(ICON_SHAPES, value);
}

export const ALLERGEN_ICON: Record<AllergenId, IconId> = {
  peanut: "peanut",
  treenut: "treenut",
  shellfish: "shellfish",
  fish: "fish",
  dairy: "dairy",
  egg: "egg",
  gluten: "gluten",
  soy: "soy",
  sesame: "sesame",
  alcohol: "alcohol",
};

export const TAG_ICON: Record<GuestTag, IconId> = {
  vip: "vip",
  regular: "regular",
  birthday: "birthday",
  anniversary: "anniversary",
  kid: "kid",
  accessible: "accessible",
  first: "first",
  rush: "rush",
};

export const STATE_ICON: Record<TableState, IconId> = {
  open: "table",
  seated: "guests",
  ordered: "ordered",
  eating: "eating",
  check: "bill",
  paid: "paid",
  dirty: "dirty",
};

export const STATE_NAME: Record<TableState, string> = {
  open: "Open",
  seated: "Seated",
  ordered: "Ordered",
  eating: "Eating",
  check: "Check down",
  paid: "Paid",
  dirty: "Needs reset",
};

export const REQUEST_ICON: Record<RequestKind, IconId> = {
  water: "water",
  check: "bill",
  help: "hand",
  refill: "cup",
  boxes: "box",
  napkins: "napkin",
};

export const ALERT_ICON: Record<AlertKind, IconId> = {
  allergy: "alert",
  "food-up": "cloche",
  request: "hand",
  "check-in": "clock",
  arriving: "door",
  out: "out",
  "course-clear": "next",
  kitchen: "chef",
  message: "telegram",
};

/** A stroked SVG for HTML surfaces. `currentColor` carries the tone, so CSS decides the colour. */
export function iconSvg(id: IconId, size = 20, label?: string): string {
  const body = ICON_SHAPES[id]
    .map((shape) => (shape.startsWith("*")
      ? `<path d="${shape.slice(1)}" fill="currentColor" stroke="none"/>`
      : `<path d="${shape}"/>`))
    .join("");
  const a11y = label ? `role="img" aria-label="${label.replace(/"/g, "&quot;")}"` : `aria-hidden="true"`;
  return `<svg class="ic" viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" `
    + `stroke-width="2" stroke-linecap="round" stroke-linejoin="round" ${a11y} focusable="false">${body}</svg>`;
}
