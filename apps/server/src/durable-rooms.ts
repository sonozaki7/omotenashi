/**
 * Durable, transactional replacement for the in-memory Rooms class.
 *
 * This file deliberately has no Omotenashi imports. The root integration supplies the
 * existing sample/engine functions through RoomAdapter. That keeps the staging module
 * portable and makes the auth boundary explicit: actor metadata is recorded, but this
 * module does not decide who is allowed to act.
 *
 * Requires Node 22.5+ (`node:sqlite`); the project already requires Node 22.13+.
 */
import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export type RoomMode = "floor" | "counter";
export type MessageStatus = "pending" | "sent" | "seen" | "failed";

export interface ActorMetadata {
  actorId: string;
  actorType?: "device" | "staff" | "connector" | "system";
  source?: string;
  requestId?: string;
  [key: string]: unknown;
}

export interface SampleStep<A> {
  at: number;
  action: A;
}

export interface Applied<F, E> {
  floor: F;
  effects: E[];
  said: string;
}

export interface RoomAdapter<F, A, E, M> {
  /** Build the same fictional sample or shared owner-demo floor as the current engine. */
  createFloor(mode: RoomMode, now: number, options: { key: string; shared: boolean }): F;
  refresh(floor: F, now: number): F;
  apply(floor: F, action: A, now: number): Applied<F, E>;
  handover(floor: F, excludedMessageIds: ReadonlySet<string>): string;
  sampleScript(mode: RoomMode): readonly SampleStep<A>[];
  messageIds(floor: F): readonly string[];
  /** Used to reject a stale async Telegram result before applying it. */
  sameMessage(floor: F, original: M): boolean;
  messageAction(channel: string, text: string): A;
  messageStatusAction(id: string, status: MessageStatus): A;
  /** Optional runtime guard. Return a human-readable error list for malformed input. */
  validateAction?(value: unknown, options?: { allowServerOnly?: boolean }): { ok: true } | { ok: false; errors: string[] };
  /** Used only for the public result type of updateDelivery. */
  messageId(original: M): string;
}

export interface RoomsOptions<F, A, E, M> {
  dbPath: string;
  adapter: RoomAdapter<F, A, E, M>;
  clock?: () => number;
  idleMs?: number;
  maxRooms?: number;
}

export interface RoomRequestOptions {
  shared?: boolean;
  requestId?: string;
  expectedVersion?: string | number;
  actor?: ActorMetadata;
  allowServerOnly?: boolean;
}

export interface FloorResult<F> {
  floor: F;
  version: string;
}

export interface ActResult<F, E> extends FloorResult<F> {
  said: string;
  effects: E[];
}

export interface CleanupResult {
  roomsDeleted: number;
  floorsDeleted: number;
}

export class RoomVersionConflictError extends Error {
  readonly code = "ROOM_VERSION_CONFLICT";
  constructor(readonly key: string, readonly mode: RoomMode, readonly expected: string, readonly actual: string) {
    super(`Room ${key}/${mode} changed: expected version ${expected}, current version ${actual}`);
    this.name = "RoomVersionConflictError";
  }
}

export class RequestConflictError extends Error {
  readonly code = "REQUEST_ID_REUSED";
  constructor(readonly requestId: string) {
    super(`Request id ${requestId} was already used with a different payload`);
    this.name = "RequestConflictError";
  }
}

export class InvalidRoomActionError extends Error {
  readonly code = "INVALID_ACTION";
  constructor(readonly errors: readonly string[]) {
    super(`Invalid action: ${errors.join("; ")}`);
    this.name = "InvalidRoomActionError";
  }
}

type SqlRow = Record<string, unknown>;
interface FloorRow<F> {
  key: string;
  mode: RoomMode;
  shared: boolean;
  startedAt: number;
  fired: number;
  version: number;
  floor: F;
  handovers: Set<string>;
}

const SCHEMA_VERSION = "1";
const DEFAULT_IDLE_MS = 2 * 24 * 60 * 60_000;
const DEFAULT_MAX_ROOMS = 5_000;

function cloneJson<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function stable(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stable).join(",")}]`;
  if (value && typeof value === "object") {
    return `{${Object.keys(value as object).sort().map((key) => `${JSON.stringify(key)}:${stable((value as Record<string, unknown>)[key])}`).join(",")}}`;
  }
  return JSON.stringify(value) ?? "null";
}

function digest(value: unknown): string {
  return createHash("sha256").update(stable(value)).digest("hex");
}

function numberValue(row: SqlRow, key: string): number {
  const value = row[key];
  if (typeof value !== "number") throw new Error(`Durable Rooms: invalid numeric column ${key}`);
  return value;
}

function stringValue(row: SqlRow, key: string): string {
  const value = row[key];
  if (typeof value !== "string") throw new Error(`Durable Rooms: invalid text column ${key}`);
  return value;
}

export class DurableRooms<F, A, E, M> {
  private readonly db: DatabaseSync;
  private readonly clock: () => number;
  private readonly idleMs: number;
  private readonly maxRooms: number;

  constructor(private readonly options: RoomsOptions<F, A, E, M>) {
    if (!options.dbPath) throw new Error("Durable Rooms requires dbPath");
    if (options.dbPath !== ":memory:") mkdirSync(dirname(options.dbPath), { recursive: true });
    this.db = new DatabaseSync(options.dbPath);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000; PRAGMA foreign_keys = ON;");
    this.db.exec(`
      CREATE TABLE IF NOT EXISTS schema_meta (
        key TEXT PRIMARY KEY,
        value TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS rooms (
        room_key TEXT PRIMARY KEY,
        shared INTEGER NOT NULL,
        touched_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS room_floors (
        room_key TEXT NOT NULL,
        mode TEXT NOT NULL CHECK (mode IN ('floor', 'counter')),
        started_at INTEGER NOT NULL,
        fired INTEGER NOT NULL,
        version INTEGER NOT NULL,
        floor_json TEXT NOT NULL,
        handovers_json TEXT NOT NULL,
        PRIMARY KEY (room_key, mode),
        FOREIGN KEY (room_key) REFERENCES rooms(room_key) ON DELETE CASCADE
      );
      CREATE TABLE IF NOT EXISTS request_dedup (
        request_key TEXT PRIMARY KEY,
        room_key TEXT NOT NULL,
        mode TEXT NOT NULL,
        operation TEXT NOT NULL,
        payload_hash TEXT NOT NULL,
        response_json TEXT NOT NULL,
        created_at INTEGER NOT NULL
      );
      CREATE TABLE IF NOT EXISTS audit_log (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        room_key TEXT NOT NULL,
        mode TEXT NOT NULL,
        operation TEXT NOT NULL,
        request_id TEXT,
        actor_json TEXT,
        expected_version TEXT,
        previous_version INTEGER,
        next_version INTEGER,
        metadata_json TEXT,
        at INTEGER NOT NULL
      );
    `);
    const schema = this.db.prepare("SELECT value FROM schema_meta WHERE key = 'schema_version'").get() as SqlRow | undefined;
    if (!schema) this.db.prepare("INSERT INTO schema_meta(key, value) VALUES ('schema_version', ?)").run(SCHEMA_VERSION);
    else if (stringValue(schema, "value") !== SCHEMA_VERSION) throw new Error(`Unsupported Durable Rooms schema ${stringValue(schema, "value")}`);
    this.clock = options.clock ?? Date.now;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.maxRooms = options.maxRooms ?? DEFAULT_MAX_ROOMS;
  }

  get size(): number {
    const row = this.db.prepare("SELECT count(*) AS count FROM rooms").get() as SqlRow;
    return numberValue(row, "count");
  }

  close(): void {
    this.db.close();
  }

  private transaction<T>(fn: () => T): T {
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = fn();
      this.db.exec("COMMIT");
      return result;
    } catch (error) {
      try { this.db.exec("ROLLBACK"); } catch { /* preserve the original error */ }
      throw error;
    }
  }

  private touchRoom(key: string, shared: boolean, now: number): boolean {
    const existing = this.db.prepare("SELECT shared FROM rooms WHERE room_key = ?").get(key) as SqlRow | undefined;
    if (!existing) {
      this.db.prepare("INSERT INTO rooms(room_key, shared, touched_at) VALUES (?, ?, ?)").run(key, shared ? 1 : 0, now);
      return shared;
    }
    this.db.prepare("UPDATE rooms SET touched_at = ? WHERE room_key = ?").run(now, key);
    return numberValue(existing, "shared") === 1;
  }

  private loadFloor(key: string, mode: RoomMode): FloorRow<F> | undefined {
    const row = this.db.prepare("SELECT r.shared, f.* FROM room_floors f JOIN rooms r ON r.room_key = f.room_key WHERE f.room_key = ? AND f.mode = ?").get(key, mode) as SqlRow | undefined;
    if (!row) return undefined;
    let handovers: unknown;
    try { handovers = JSON.parse(stringValue(row, "handovers_json")); } catch { throw new Error(`Durable Rooms: corrupt handovers for ${key}/${mode}`); }
    if (!Array.isArray(handovers) || handovers.some((item) => typeof item !== "string")) throw new Error(`Durable Rooms: corrupt handovers for ${key}/${mode}`);
    return {
      key,
      mode,
      shared: numberValue(row, "shared") === 1,
      startedAt: numberValue(row, "started_at"),
      fired: numberValue(row, "fired"),
      version: numberValue(row, "version"),
      floor: JSON.parse(stringValue(row, "floor_json")) as F,
      handovers: new Set(handovers),
    };
  }

  private saveFloor(slot: FloorRow<F>): void {
    this.db.prepare(`
      INSERT INTO room_floors(room_key, mode, started_at, fired, version, floor_json, handovers_json)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(room_key, mode) DO UPDATE SET
        started_at = excluded.started_at,
        fired = excluded.fired,
        version = excluded.version,
        floor_json = excluded.floor_json,
        handovers_json = excluded.handovers_json
    `).run(slot.key, slot.mode, slot.startedAt, slot.fired, slot.version, JSON.stringify(slot.floor), JSON.stringify([...slot.handovers]));
  }

  private createFloor(key: string, mode: RoomMode, requestedShared: boolean, now: number): FloorRow<F> {
    const shared = this.touchRoom(key, requestedShared, now);
    let slot = this.loadFloor(key, mode);
    if (!slot) {
      const floor = this.options.adapter.refresh(this.options.adapter.createFloor(mode, now, { key, shared }), now);
      slot = { key, mode, shared, startedAt: now, fired: 0, version: 1, floor, handovers: new Set() };
      this.saveFloor(slot);
    }
    return slot;
  }

  private progress(slot: FloorRow<F>, now: number): void {
    if (!slot.shared) {
      const script = this.options.adapter.sampleScript(slot.mode);
      while (slot.fired < script.length && now - slot.startedAt >= script[slot.fired]!.at) {
        const applied = this.options.adapter.apply(slot.floor, script[slot.fired]!.action, slot.startedAt + script[slot.fired]!.at);
        slot.floor = applied.floor;
        slot.fired += 1;
        slot.version += 1;
      }
    }
    const beforeNow = Number((slot.floor as { now?: unknown }).now);
    slot.floor = this.options.adapter.refresh(slot.floor, now);
    if (Number.isFinite(beforeNow) && Math.floor(beforeNow / 60_000) !== Math.floor(now / 60_000)) slot.version += 1;
  }

  private normalizeOptions(sharedOrOptions: boolean | RoomRequestOptions, extra: RoomRequestOptions = {}): { shared: boolean; options: RoomRequestOptions } {
    return typeof sharedOrOptions === "boolean"
      ? { shared: sharedOrOptions, options: extra }
      : { shared: sharedOrOptions.shared ?? false, options: sharedOrOptions };
  }

  private requestKey(key: string, mode: RoomMode, operation: string, requestId: string): string {
    return `${key}\u0000${mode}\u0000${operation}\u0000${requestId}`;
  }

  private validateRequestId(requestId: string | undefined): void {
    if (requestId !== undefined && (!requestId || requestId.length > 128)) throw new Error("requestId must be 1-128 characters");
  }

  private cached<T>(key: string, mode: RoomMode, operation: string, requestId: string | undefined, payload: unknown): T | undefined {
    if (!requestId) return undefined;
    const row = this.db.prepare("SELECT payload_hash, response_json FROM request_dedup WHERE request_key = ?").get(this.requestKey(key, mode, operation, requestId)) as SqlRow | undefined;
    if (!row) return undefined;
    if (stringValue(row, "payload_hash") !== digest(payload)) throw new RequestConflictError(requestId);
    return JSON.parse(stringValue(row, "response_json")) as T;
  }

  private cache<T>(key: string, mode: RoomMode, operation: string, requestId: string | undefined, payload: unknown, response: T, now: number): void {
    if (!requestId) return;
    this.db.prepare("INSERT INTO request_dedup(request_key, room_key, mode, operation, payload_hash, response_json, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)")
      .run(this.requestKey(key, mode, operation, requestId), key, mode, operation, digest(payload), JSON.stringify(response), now);
  }

  private audit(key: string, mode: RoomMode, operation: string, options: RoomRequestOptions, previousVersion: number | undefined, nextVersion: number | undefined, now: number, metadata?: unknown): void {
    this.db.prepare(`INSERT INTO audit_log(room_key, mode, operation, request_id, actor_json, expected_version, previous_version, next_version, metadata_json, at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(key, mode, operation, options.requestId ?? null, options.actor ? JSON.stringify(options.actor) : null,
        options.expectedVersion === undefined ? null : String(options.expectedVersion), previousVersion ?? null, nextVersion ?? null,
        metadata === undefined ? null : JSON.stringify(metadata), now);
  }

  private assertVersion(slot: FloorRow<F>, expected: string | number | undefined): void {
    if (expected === undefined) return;
    const value = String(expected);
    if (value !== String(slot.version)) throw new RoomVersionConflictError(slot.key, slot.mode, value, String(slot.version));
  }

  floor(key: string, mode: RoomMode, shared = false): FloorResult<F> {
    return this.transaction(() => {
      const now = this.clock();
      const slot = this.createFloor(key, mode, shared, now);
      this.progress(slot, now);
      this.touchRoom(key, slot.shared, now);
      this.saveFloor(slot);
      return { floor: cloneJson(slot.floor), version: String(slot.version) };
    });
  }

  act(key: string, mode: RoomMode, action: A, sharedOrOptions: boolean | RoomRequestOptions = false, extra: RoomRequestOptions = {}): ActResult<F, E> {
    const normalized = this.normalizeOptions(sharedOrOptions, extra);
    return this.transaction(() => {
      const now = this.clock();
      this.validateRequestId(normalized.options.requestId);
      const payload = { action, expectedVersion: normalized.options.expectedVersion };
      const cached = this.cached<ActResult<F, E>>(key, mode, "act", normalized.options.requestId, payload);
      if (cached) return cached;
      const slot = this.createFloor(key, mode, normalized.shared, now);
      this.progress(slot, now);
      this.assertVersion(slot, normalized.options.expectedVersion);
      if (this.options.adapter.validateAction) {
        const checked = this.options.adapter.validateAction(action, { allowServerOnly: normalized.options.allowServerOnly });
        if (!checked.ok) throw new InvalidRoomActionError(checked.errors);
      }
      const applied = this.options.adapter.apply(slot.floor, action, now);
      slot.floor = applied.floor;
      slot.version += 1;
      this.saveFloor(slot);
      const result = { floor: cloneJson(slot.floor), version: String(slot.version), said: applied.said, effects: cloneJson(applied.effects) };
      this.cache(key, mode, "act", normalized.options.requestId, payload, result, now);
      this.audit(key, mode, "act", normalized.options, slot.version - 1, slot.version, now);
      return result;
    });
  }

  draftHandover(key: string, mode: RoomMode, sharedOrOptions: boolean | RoomRequestOptions = false, extra: RoomRequestOptions = {}): string {
    const normalized = this.normalizeOptions(sharedOrOptions, extra);
    return this.transaction(() => {
      const now = this.clock();
      this.validateRequestId(normalized.options.requestId);
      const payload = { expectedVersion: normalized.options.expectedVersion };
      const cached = this.cached<{ text: string }>(key, mode, "draft-handover", normalized.options.requestId, payload);
      if (cached) return cached.text;
      const slot = this.createFloor(key, mode, normalized.shared, now);
      this.progress(slot, now);
      this.assertVersion(slot, normalized.options.expectedVersion);
      this.saveFloor(slot);
      const currentIds = new Set(this.options.adapter.messageIds(slot.floor));
      const excluded = new Set([...slot.handovers].filter((id) => currentIds.has(id)));
      const result = { text: this.options.adapter.handover(slot.floor, excluded) };
      this.cache(key, mode, "draft-handover", normalized.options.requestId, payload, result, now);
      return result.text;
    });
  }

  saveHandover(key: string, mode: RoomMode, text: string, sharedOrOptions: boolean | RoomRequestOptions = false, extra: RoomRequestOptions = {}): ActResult<F, E> {
    const normalized = this.normalizeOptions(sharedOrOptions, extra);
    return this.transaction(() => {
      const now = this.clock();
      this.validateRequestId(normalized.options.requestId);
      const payload = { text, expectedVersion: normalized.options.expectedVersion };
      const cached = this.cached<ActResult<F, E>>(key, mode, "save-handover", normalized.options.requestId, payload);
      if (cached) return cached;
      const slot = this.createFloor(key, mode, normalized.shared, now);
      this.progress(slot, now);
      this.assertVersion(slot, normalized.options.expectedVersion);
      const applied = this.options.adapter.apply(slot.floor, this.options.adapter.messageAction("manager", text), now);
      slot.floor = applied.floor;
      slot.version += 1;
      const currentIds = new Set(this.options.adapter.messageIds(slot.floor));
      for (const id of slot.handovers) if (!currentIds.has(id)) slot.handovers.delete(id);
      const newMessageId = applied.effects.find((effect) => {
        if (!effect || typeof effect !== "object") return false;
        return (effect as { kind?: unknown }).kind === "message" && typeof (effect as { id?: unknown }).id === "string";
      }) as unknown as { id?: string } | undefined;
      if (newMessageId?.id) slot.handovers.add(newMessageId.id);
      this.saveFloor(slot);
      const result = { floor: cloneJson(slot.floor), version: String(slot.version), said: applied.said, effects: cloneJson(applied.effects) };
      this.cache(key, mode, "save-handover", normalized.options.requestId, payload, result, now);
      this.audit(key, mode, "save-handover", normalized.options, slot.version - 1, slot.version, now, { textLength: text.length });
      return result;
    });
  }

  updateDelivery(key: string, mode: RoomMode, original: M, status: MessageStatus, options: RoomRequestOptions = {}): ActResult<F, E> | undefined {
    return this.transaction(() => {
      const now = this.clock();
      const room = this.db.prepare("SELECT shared FROM rooms WHERE room_key = ?").get(key) as SqlRow | undefined;
      const slot = room ? this.loadFloor(key, mode) : undefined;
      if (!slot || !this.options.adapter.sameMessage(slot.floor, original)) return undefined;
      this.assertVersion(slot, options.expectedVersion);
      const applied = this.options.adapter.apply(slot.floor, this.options.adapter.messageStatusAction(this.options.adapter.messageId(original), status), now);
      slot.floor = applied.floor;
      slot.version += 1;
      this.saveFloor(slot);
      this.audit(key, mode, "update-delivery", options, slot.version - 1, slot.version, now, { status });
      return { floor: cloneJson(slot.floor), version: String(slot.version), said: applied.said, effects: cloneJson(applied.effects) };
    });
  }

  setMenu(key: string, mode: RoomMode, menu: unknown, options: RoomRequestOptions = {}): FloorResult<F> {
    return this.mutateExternal(key, mode, true, options, "set-menu", (slot) => {
      const next = { ...(slot.floor as Record<string, unknown>), menu } as F;
      slot.floor = this.options.adapter.refresh(next, this.clock());
    });
  }

  setReservations(key: string, mode: RoomMode, reservations: unknown, options: RoomRequestOptions = {}): FloorResult<F> {
    return this.mutateExternal(key, mode, true, options, "set-reservations", (slot) => {
      const floor = slot.floor as Record<string, unknown>;
      const existing = Array.isArray(floor.reservations) ? floor.reservations as { id?: unknown; arrived?: unknown }[] : [];
      const arrived = new Set(existing.filter((item) => item.arrived).map((item) => item.id));
      const nextReservations = Array.isArray(reservations)
        ? reservations.map((item) => ({ ...(item as object), ...((item as { id?: unknown }).id !== undefined && arrived.has((item as { id?: unknown }).id) ? { arrived: true } : {}) }))
        : reservations;
      slot.floor = this.options.adapter.refresh({ ...floor, reservations: nextReservations } as F, this.clock());
    });
  }

  private mutateExternal(key: string, mode: RoomMode, shared: boolean, options: RoomRequestOptions, operation: string, change: (slot: FloorRow<F>) => void): FloorResult<F> {
    return this.transaction(() => {
      const now = this.clock();
      this.validateRequestId(options.requestId);
      const slot = this.createFloor(key, mode, shared, now);
      this.progress(slot, now);
      this.assertVersion(slot, options.expectedVersion);
      const previous = slot.version;
      change(slot);
      slot.version += 1;
      this.saveFloor(slot);
      this.audit(key, mode, operation, options, previous, slot.version, now);
      return { floor: cloneJson(slot.floor), version: String(slot.version) };
    });
  }

  /** Explicit maintenance only. Active rooms are never deleted by this method. */
  cleanup(now = this.clock(), idleMs = this.idleMs): CleanupResult {
    return this.transaction(() => {
      const cutoff = now - idleMs;
      const before = this.size;
      const floorBefore = numberValue(this.db.prepare("SELECT count(*) AS count FROM room_floors").get() as SqlRow, "count");
      this.db.prepare("DELETE FROM rooms WHERE touched_at < ?").run(cutoff);
      const after = this.size;
      const floorAfter = numberValue(this.db.prepare("SELECT count(*) AS count FROM room_floors").get() as SqlRow, "count");
      return { roomsDeleted: before - after, floorsDeleted: floorBefore - floorAfter };
    });
  }

  /** Explicitly resets one mode. It does not remove the room or any other mode. */
  reset(key: string, mode: RoomMode, options: RoomRequestOptions = {}): void {
    this.transaction(() => {
      const now = this.clock();
      const slot = this.loadFloor(key, mode);
      if (!slot) return;
      this.assertVersion(slot, options.expectedVersion);
      this.db.prepare("DELETE FROM room_floors WHERE room_key = ? AND mode = ?").run(key, mode);
      this.db.prepare("UPDATE rooms SET touched_at = ? WHERE room_key = ?").run(now, key);
      this.audit(key, mode, "reset", options, slot.version, undefined, now);
    });
  }

  /** Useful for focused operational checks without exposing database internals. */
  auditCount(): number {
    const row = this.db.prepare("SELECT count(*) AS count FROM audit_log").get() as SqlRow;
    return numberValue(row, "count");
  }

  /** Room count is intentionally only a diagnostic; cleanup is explicit and never automatic. */
  roomLimit(): number {
    return this.maxRooms;
  }
}
