// The menu and its allergen matrix, kept where the chef already keeps it: a Notion database.
//
// One row per dish. Properties (names are case-insensitive):
//   Name       title       "New England clam chowder"
//   Short      text        "Clam chowder" (what the glasses show; defaults to Name)
//   Allergens  multi-select Peanut, Tree nut, Shellfish, Fish, Dairy, Egg, Gluten, Soy, Sesame, Alcohol
//   Section    select      Drinks, Starters, Mains, Sides, Dessert, Course
//   Station    select      Grill, Fry, Cold, Bar, Pastry, Sushi
//   Swaps      text        "shellfish: tomato-soup, dairy: tomato-soup" (alternatives for kitchen review, not clearance)
//   Description, Pairing, Tip  text  venue-maintained menu and training notes
//   Say        text        what the chef says when serving (omakase)
//   Order      number      course order (omakase)
//   86         checkbox    out for the night
// The page id's last 8 characters become the dish id unless the row has an "Id" text property.

import { ALLERGENS, type AllergenId, type Course, type Dish } from "../../../../shared/contract.js";
import { normalize } from "../../../../shared/intents.js";
import type { Fetch } from "./telegram.js";

type Prop = { type: string; title?: { plain_text: string }[]; rich_text?: { plain_text: string }[]; multi_select?: { name: string }[]; select?: { name: string } | null; number?: number | null; checkbox?: boolean };
type Page = { id: string; properties: Record<string, Prop> };

function prop(page: Page, name: string): Prop | undefined {
  const key = Object.keys(page.properties).find((item) => item.toLowerCase() === name.toLowerCase());
  return key ? page.properties[key] : undefined;
}

function text(value: Prop | undefined): string {
  const parts = value?.title ?? value?.rich_text ?? [];
  return parts.map((part) => part.plain_text).join("").trim();
}

function allergenOf(name: string): AllergenId | undefined {
  const id = name.trim().toLowerCase().replace(/\s+/g, "") as AllergenId;
  if (ALLERGENS.includes(id)) return id;
  // A database tag is one category, not a sentence. Never turn "milk and egg" into dairy alone.
  const aliases: Record<string, AllergenId> = { milk: "dairy", lactose: "dairy", wheat: "gluten", soya: "soy", eggs: "egg", peanuts: "peanut", "tree-nut": "treenut" };
  return Object.hasOwn(aliases, id) ? aliases[id] : undefined;
}

const SECTIONS = ["drinks", "starters", "mains", "sides", "dessert", "course"] as const;
const STATIONS = ["grill", "fry", "cold", "bar", "pastry", "sushi"] as const;

export function pageToDish(page: Page): { dish: Dish; order?: number } | null {
  const name = text(prop(page, "Name"));
  if (!name) return null;
  const id = text(prop(page, "Id")) || normalize(text(prop(page, "Short")) || name).replace(/\s+/g, "-").slice(0, 32) || page.id.slice(-8);
  const allergens = (prop(page, "Allergens")?.multi_select ?? []).map((item) => {
    const allergen = allergenOf(item.name);
    if (!allergen) throw new Error("Notion menu rejected: use one supported allergen category per tag");
    return allergen;
  });
  const sectionName = prop(page, "Section")?.select?.name?.toLowerCase();
  const stationName = prop(page, "Station")?.select?.name?.toLowerCase();
  const subs: Dish["subs"] = {};
  for (const pair of text(prop(page, "Swaps")).split(",")) {
    const [left, right] = pair.split(":").map((part) => part?.trim());
    const allergen = left ? allergenOf(left) : undefined;
    if (left && !allergen) throw new Error("Notion menu rejected: unsupported alternative allergen category");
    if (allergen && right) subs[allergen] = right;
  }
  const dish: Dish = {
    id,
    name,
    short: text(prop(page, "Short")) || name,
    allergens: [...new Set(allergens)],
    section: (SECTIONS as readonly string[]).includes(sectionName ?? "") ? sectionName as Dish["section"] : "mains",
    station: (STATIONS as readonly string[]).includes(stationName ?? "") ? stationName as Dish["station"] : "cold",
    ...(Object.keys(subs).length ? { subs } : {}),
    ...(text(prop(page, "Say")) ? { say: text(prop(page, "Say")) } : {}),
    ...(text(prop(page, "Description")) ? { description: text(prop(page, "Description")) } : {}),
    ...(text(prop(page, "Pairing")) ? { pairing: text(prop(page, "Pairing")) } : {}),
    ...(text(prop(page, "Tip")) ? { tip: text(prop(page, "Tip")) } : {}),
    ...(prop(page, "86")?.checkbox ? { out: true } : {}),
  };
  const order = prop(page, "Order")?.number;
  return { dish, ...(typeof order === "number" ? { order } : {}) };
}

export interface NotionMenu {
  menu: Dish[];
  /** Omakase courses in Order, for rows that have one. */
  courses: Course[];
}

export async function loadNotionMenu(token: string, database: string, fetcher: Fetch = fetch): Promise<NotionMenu> {
  const rows: { dish: Dish; order?: number }[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < 10; page++) {
    const response = await fetcher(`https://api.notion.com/v1/databases/${database}/query`, {
      method: "POST",
      headers: { authorization: `Bearer ${token}`, "notion-version": "2022-06-28", "content-type": "application/json" },
      body: JSON.stringify({ page_size: 100, ...(cursor ? { start_cursor: cursor } : {}) }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Notion query ${response.status}`);
    const body = await response.json() as { results: Page[]; has_more: boolean; next_cursor: string | null };
    for (const result of body.results) {
      const row = pageToDish(result);
      if (row) rows.push(row);
    }
    if (!body.has_more || !body.next_cursor) break;
    cursor = body.next_cursor;
  }
  const courses = rows
    .filter((row) => row.order !== undefined && row.dish.section === "course")
    .sort((a, b) => a.order! - b.order!)
    .map((row, index) => ({ id: `c${index + 1}`, dish: row.dish.id }));
  return { menu: rows.map((row) => row.dish), courses };
}
