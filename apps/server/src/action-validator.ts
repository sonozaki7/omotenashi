/** Runtime boundary validator for actions received from HTTP/device clients.
 *
 * The validator is pure: it never calls the state machine. Call it before `Rooms.act` so malformed
 * input cannot mutate state. Internal connectors should pass allowServerOnly: true for inbox and
 * delivery-status actions after their own authentication checks.
 */

export type ActionValidationResult<A = Record<string, unknown>> =
  | { ok: true; action: A }
  | { ok: false; errors: string[] };

export interface ActionValidationOptions {
  allowServerOnly?: boolean;
  maxGuests?: number;
  maxSeats?: number;
  maxText?: number;
  maxTable?: number;
  maxId?: number;
}

const TYPES = new Set([
  "seat", "order", "fire", "remove-draft", "up", "serve", "request", "done-request", "check", "paid", "clear",
  "restrict", "tag", "note", "swap", "out", "ack", "seat-done", "next-course", "kitchen", "arrive", "message",
  "inbox", "message-status", "resolve-message", "read",
]);
const SERVER_ONLY = new Set(["inbox", "message-status"]);
const REQUESTS = new Set(["water", "check", "help", "refill", "boxes", "napkins"]);
const ALLERGENS = new Set(["peanut", "treenut", "shellfish", "fish", "dairy", "egg", "gluten", "soy", "sesame", "alcohol"]);
const SEVERITIES = new Set(["severe", "avoid", "pref"]);
const TAGS = new Set(["vip", "regular", "birthday", "anniversary", "kid", "accessible", "first", "rush"]);
const STATUSES = new Set(["pending", "sent", "seen", "failed"]);
const DEFAULTS = { maxGuests: 12, maxSeats: 12, maxText: 280, maxTable: 32, maxId: 128 };
type ResolvedOptions = typeof DEFAULTS & { allowServerOnly: boolean };

type Obj = Record<string, unknown>;

function isObject(value: unknown): value is Obj {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function text(value: unknown, field: string, max: number, errors: string[], required = true): value is string {
  if (value === undefined && !required) return false;
  if (typeof value !== "string" || !value.trim()) {
    errors.push(`${field} must be a non-empty string`);
    return false;
  }
  if (value.length > max) errors.push(`${field} exceeds ${max} characters`);
  return true;
}

function integer(value: unknown, field: string, min: number, max: number, errors: string[], required = true): value is number {
  if (value === undefined && !required) return false;
  if (!Number.isSafeInteger(value) || (value as number) < min || (value as number) > max) {
    errors.push(`${field} must be an integer from ${min} to ${max}`);
    return false;
  }
  return true;
}

function enumValue(value: unknown, field: string, values: Set<string>, errors: string[], required = true): value is string {
  if (value === undefined && !required) return false;
  if (typeof value !== "string" || !values.has(value)) {
    errors.push(`${field} is not supported`);
    return false;
  }
  return true;
}

function commonTableSeat(action: Obj, errors: string[], options: ResolvedOptions): void {
  if (action.table !== undefined) text(action.table, "table", options.maxTable, errors);
  if (action.seat !== undefined) integer(action.seat, "seat", 1, options.maxSeats, errors);
}

function noUnknown(action: Obj, allowed: readonly string[], errors: string[]): void {
  const fields = new Set(["type", ...allowed]);
  for (const key of Object.keys(action)) if (!fields.has(key)) errors.push(`unexpected field ${key}`);
}

/**
 * Validate and return the same action object typed as a generic action shape.
 * The root integration can provide its concrete `Action` type at the call site.
 */
export function validateAction<A = Record<string, unknown>>(value: unknown, input: ActionValidationOptions = {}): ActionValidationResult<A> {
  const options: ResolvedOptions = { ...DEFAULTS, allowServerOnly: false, ...input };
  const errors: string[] = [];
  if (!isObject(value)) return { ok: false, errors: ["action must be a JSON object"] };
  const type = value.type;
  if (typeof type !== "string" || !TYPES.has(type)) return { ok: false, errors: ["type is not a supported action"] };
  if (!options.allowServerOnly && SERVER_ONLY.has(type)) return { ok: false, errors: [`${type} is server-only`] };

  switch (type) {
    case "seat":
      noUnknown(value, ["table", "guests", "party"], errors);
      text(value.table, "table", options.maxTable, errors);
      integer(value.guests, "guests", 1, options.maxGuests, errors);
      if (value.party !== undefined) text(value.party, "party", 80, errors);
      break;
    case "order":
      noUnknown(value, ["table", "dish", "seat", "note"], errors);
      text(value.table, "table", options.maxTable, errors); text(value.dish, "dish", options.maxId, errors);
      commonTableSeat(value, errors, options);
      if (value.note !== undefined) text(value.note, "note", options.maxText, errors);
      break;
    case "fire": case "up": case "serve": case "check": case "paid": case "clear":
      noUnknown(value, ["table"], errors); text(value.table, "table", options.maxTable, errors); break;
    case "remove-draft":
      noUnknown(value, ["table", "line"], errors); text(value.table, "table", options.maxTable, errors); text(value.line, "line", options.maxId, errors); break;
    case "request":
      noUnknown(value, ["table", "kind"], errors); text(value.table, "table", options.maxTable, errors); enumValue(value.kind, "kind", REQUESTS, errors); break;
    case "done-request":
      noUnknown(value, ["table", "kind"], errors); text(value.table, "table", options.maxTable, errors); enumValue(value.kind, "kind", REQUESTS, errors, false); break;
    case "restrict":
      noUnknown(value, ["table", "seat", "allergen", "severity"], errors); text(value.table, "table", options.maxTable, errors);
      commonTableSeat(value, errors, options); enumValue(value.allergen, "allergen", ALLERGENS, errors); enumValue(value.severity, "severity", SEVERITIES, errors); break;
    case "tag":
      noUnknown(value, ["table", "seat", "tag"], errors); text(value.table, "table", options.maxTable, errors); commonTableSeat(value, errors, options); enumValue(value.tag, "tag", TAGS, errors); break;
    case "note": case "kitchen":
      noUnknown(value, type === "note" ? ["table", "seat", "text"] : ["table", "text"], errors);
      if (type === "note") commonTableSeat(value, errors, options);
      if (type === "kitchen" && value.table !== undefined) text(value.table, "table", options.maxTable, errors);
      text(value.text, "text", options.maxText, errors); break;
    case "swap":
      noUnknown(value, ["table", "seat", "from", "to"], errors); text(value.table, "table", options.maxTable, errors); commonTableSeat(value, errors, options);
      text(value.from, "from", options.maxId, errors); text(value.to, "to", options.maxId, errors); break;
    case "out":
      noUnknown(value, ["dish"], errors); text(value.dish, "dish", options.maxId, errors); break;
    case "ack":
      noUnknown(value, ["alert"], errors); text(value.alert, "alert", options.maxId, errors); break;
    case "seat-done":
      noUnknown(value, ["seat"], errors); integer(value.seat, "seat", 1, options.maxSeats, errors); break;
    case "next-course":
      noUnknown(value, [], errors); break;
    case "arrive":
      noUnknown(value, ["reservation", "table"], errors); text(value.reservation, "reservation", options.maxId, errors); if (value.table !== undefined) text(value.table, "table", options.maxTable, errors); break;
    case "message": case "inbox":
      noUnknown(value, type === "message" ? ["channel", "text", "table", "seat"] : ["channel", "text", "from", "table", "seat"], errors);
      text(value.channel, "channel", 64, errors); text(value.text, "text", options.maxText, errors); commonTableSeat(value, errors, options);
      if (type === "inbox" && value.from !== undefined) text(value.from, "from", 64, errors); break;
    case "message-status":
      noUnknown(value, ["id", "status"], errors); text(value.id, "id", options.maxId, errors); enumValue(value.status, "status", STATUSES, errors); break;
    case "resolve-message":
      noUnknown(value, ["id"], errors); text(value.id, "id", options.maxId, errors); break;
    case "read":
      noUnknown(value, ["id", "channel"], errors); if (value.id !== undefined) text(value.id, "id", options.maxId, errors); if (value.channel !== undefined) text(value.channel, "channel", 64, errors); break;
  }
  return errors.length ? { ok: false, errors } : { ok: true, action: value as A };
}
