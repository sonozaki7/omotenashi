// Claude places a spoken phrase the deterministic rules could not ("the four-top by the window wants
// to split it three ways"). It only ever proposes one action in the floor's own vocabulary; the
// result goes through `validateAction`, so a made-up table, dish or allergen is dropped, not applied.
// Never called for guests' small talk: the hands-free router discards that before it gets here.

import Anthropic from "@anthropic-ai/sdk";
import { ALLERGENS, REQUEST_NAME, type Action, type Floor } from "../../../../shared/contract.js";
import { validateAction } from "../../../../shared/intents.js";

export const CLAUDE_MODEL = "claude-opus-5-5";

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["action", "confirm"],
  properties: {
    action: {
      type: "object",
      additionalProperties: false,
      required: ["type"],
      properties: {
        type: { type: "string", enum: ["order", "restrict", "request", "note", "out", "seat", "fire", "serve", "check", "paid", "clear", "next-course", "none"] },
        table: { type: "string" },
        seat: { type: "integer" },
        dish: { type: "string" },
        allergen: { type: "string", enum: [...ALLERGENS] },
        severity: { type: "string", enum: ["severe", "avoid", "pref"] },
        kind: { type: "string", enum: Object.keys(REQUEST_NAME) },
        guests: { type: "integer" },
        text: { type: "string" },
      },
    },
    confirm: { type: "string", description: "Under 40 characters, for a glasses display, e.g. 'T4 S2 no shellfish (severe)'." },
  },
} as const;

function context(floor: Floor, table?: string): string {
  const tables = floor.tables.map((item) => `${item.id} (${item.state}, ${item.seats.length} guests)`).join("; ");
  const menu = floor.menu.map((dish) => `${dish.id}: ${dish.short} [${dish.allergens.join(", ") || "none"}]`).join("\n");
  return `Room: ${floor.mode === "counter" ? "omakase counter (table id is always 'counter', seats 1-8)" : "diner floor"}\nTables: ${tables}\nThe server is looking at table: ${table ?? "none"}\nMenu (id: name [allergens]):\n${menu}`;
}

export interface Placed {
  action: Action;
  confirm: string;
}

export class ClaudeIntents {
  private readonly client: Anthropic | undefined;

  constructor(apiKey: string | undefined, client?: Anthropic) {
    this.client = client ?? (apiKey ? new Anthropic({ apiKey, timeout: 15_000, maxRetries: 1 }) : undefined);
  }

  get enabled(): boolean {
    return Boolean(this.client);
  }

  async place(phrase: string, floor: Floor, table?: string): Promise<Placed | null> {
    if (!this.client) return null;
    const response = await this.client.beta.messages.create({
      model: CLAUDE_MODEL,
      max_tokens: 1024,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "low", format: { type: "json_schema", schema: SCHEMA } },
      system: "You turn one short phrase a restaurant server or chef said into exactly one action on the floor. Use only table ids, seat numbers, dish ids and allergens that appear in the context. If the phrase is not an instruction about the floor, or you are unsure which table or dish it means, return type \"none\". Never invent a dish or a table.",
      messages: [{ role: "user", content: `${context(floor, table)}\n\nPhrase: "${phrase.slice(0, 300)}"` }],
    });
    if (response.stop_reason === "refusal" || response.stop_reason === "max_tokens") return null;
    const block = response.content.find((item) => item.type === "text");
    if (!block || block.type !== "text") return null;
    let parsed: { action?: Record<string, unknown>; confirm?: unknown };
    try {
      parsed = JSON.parse(block.text) as typeof parsed;
    } catch {
      return null;
    }
    if (!parsed.action || parsed.action.type === "none") return null;
    const action = validateAction(parsed.action, floor);
    if (!action) return null;
    const confirm = typeof parsed.confirm === "string" && parsed.confirm.trim() ? parsed.confirm.trim().slice(0, 60) : action.type;
    return { action, confirm };
  }
}
