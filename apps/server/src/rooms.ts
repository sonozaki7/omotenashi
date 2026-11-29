// Room state is durable in production and remains constructor-compatible with the
// original in-memory Rooms class used by the glasses server and its tests.

import type { Action, Effect, Floor, MessageStatus, Mode, TeamMessage } from "../../../shared/contract.js";
import { DatabaseSync } from "node:sqlite";
import { chmodSync } from "node:fs";
import { AsyncLocalStorage } from "node:async_hooks";
import { apply, refresh } from "../../../shared/engine.js";
import { handoverText } from "../../../shared/handover.js";
import { sampleFloor, sampleScript, waiterFloor, withChannels } from "../../../shared/sample.js";
import { validateAction } from "./action-validator.js";
import {
  DurableRooms,
  type RoomRequestOptions,
  type RoomAdapter,
  type SampleStep,
} from "./durable-rooms.js";

export { InvalidRoomActionError, RequestConflictError, RoomVersionConflictError } from "./durable-rooms.js";
export type { ActorMetadata, RoomRequestOptions } from "./durable-rooms.js";

export const MAX_ROOMS = 5_000;
export const IDLE_MS = 2 * 24 * 60 * 60_000;

type RoomAction = Action;
type RoomEffect = Effect;

const adapter: RoomAdapter<Floor, RoomAction, RoomEffect, TeamMessage> = {
  createFloor(mode, now, options) {
    if (options.shared && options.key === "HARBOR-DEMO" && mode === "floor") {
      const floor = withChannels(waiterFloor(now), ["kitchen", "manager"]);
      return { ...floor, channels: floor.channels.filter((channel) => ["kitchen", "manager"].includes(channel.id)) };
    }
    return sampleFloor(mode, now);
  },
  refresh,
  apply,
  handover: (floor, excluded) => handoverText({ ...floor, messages: floor.messages.filter((message) => !excluded.has(message.id)) }),
  sampleScript: (mode): readonly SampleStep<RoomAction>[] => sampleScript(mode),
  messageIds: (floor) => floor.messages.map((message) => message.id),
  sameMessage: (floor, original) => floor.messages.some((message) => message.id === original.id && message.dir === "out"
    && message.at === original.at && message.channel === original.channel && message.text === original.text),
  messageAction: (channel, text): RoomAction => ({ type: "message", channel, text }),
  messageStatusAction: (id, status): RoomAction => ({ type: "message-status", id, status }),
  validateAction: (value, options) => {
    // The public validator counts UTF-16 code units. The API limit is expressed
    // in user-visible characters, matching cleanText and the existing clients.
    const candidate = value && typeof value === "object" && !Array.isArray(value) &&
      ((value as { type?: unknown }).type === "message" || (value as { type?: unknown }).type === "note") &&
      typeof (value as { text?: unknown }).text === "string" && Boolean((value as { text: string }).text) && Array.from((value as { text: string }).text).length <= 280
      ? { ...(value as Record<string, unknown>), text: "x" }
      : value;
    const checked = validateAction<Action>(candidate, options);
    return checked.ok ? { ok: true, action: value as Action } : checked;
  },
  messageId: (original) => original.id,
};

type Durable = DurableRooms<Floor, RoomAction, RoomEffect, TeamMessage>;

export interface VenueSetup {
  name: string;
  section: string;
  tables: Floor["tables"];
  menu: Floor["menu"];
  serviceGuide: string[];
}

/** Compatibility facade over the durable SQLite room store. */
export class Rooms {
  private readonly durable: Durable;
  private readonly venueSetups = new Map<string, VenueSetup>();
  private readonly metadata: DatabaseSync;
  private readonly trustedRequest = new AsyncLocalStorage<string>();

  constructor(
    clock: () => number = Date.now,
    private readonly teamChannels: readonly string[] = [],
    private readonly scenario: "legacy" | "harbor-table" = "legacy",
    dbPath = ":memory:",
  ) {
    this.durable = new DurableRooms({ dbPath, clock, idleMs: IDLE_MS, maxRooms: MAX_ROOMS, adapter: {
      ...adapter,
      createFloor: (mode, now, options) => {
        if (options.shared && !options.key.startsWith("venue:") && this.scenario === "harbor-table" && mode === "floor") {
          const base = waiterFloor(now);
          base.channels = base.channels.filter((channel) => this.teamChannels.includes(channel.id));
          const lead = base.channels.find((channel) => channel.id === "manager");
          if (lead) lead.name = "Floor lead / Mei";
          return withChannels(base, this.teamChannels);
        }
        const base = sampleFloor(mode, now);
        const setup = this.venueSetups.get(options.key);
        if (options.key.startsWith("venue:") && setup) {
          const venue: Floor = {
            ...base,
            venue: { name: setup.name, kind: "Configured venue", section: setup.section },
            tables: setup.tables,
            menu: setup.menu,
            reservations: [],
            alerts: [],
            kitchen: [],
            messages: [],
            notes: [],
            seq: 0,
          };
          (venue as Floor & { serviceGuide?: string[] }).serviceGuide = setup.serviceGuide;
          return venue;
        }
        if (options.key.startsWith("venue:")) {
          return { ...base, venue: { name: "Configured venue", kind: "Venue", section: "Floor" }, tables: [], menu: [], reservations: [], alerts: [], kitchen: [], messages: [], notes: [], seq: 0 };
        }
        return options.shared ? withChannels(base, this.teamChannels) : base;
      },
    } });
    const metadataPath = dbPath === ":memory:" ? ":memory:" : `${dbPath}.metadata.sqlite`;
    this.metadata = new DatabaseSync(metadataPath);
    this.metadata.exec(`PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS venue_setups (room_key TEXT PRIMARY KEY, payload TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS delivery_claims (marker TEXT PRIMARY KEY, status TEXT NOT NULL, created_at INTEGER NOT NULL);`);
    if (metadataPath !== ":memory:") chmodSync(metadataPath, 0o600);
    for (const row of this.metadata.prepare('SELECT room_key,payload FROM venue_setups').all()) {
      this.venueSetups.set(String(row.room_key), JSON.parse(String(row.payload)) as VenueSetup);
    }
  }

  get size(): number { return this.durable.size; }
  close(): void { this.metadata.close(); this.durable.close(); }

  async withTrustedRequestId<T>(requestId: string, work: () => Promise<T>): Promise<T> {
    return this.trustedRequest.run(requestId, work);
  }

  floor(key: string, mode: Mode, shared = false): { floor: Floor; version: string } {
    return this.durable.floor(key, mode, shared);
  }

  act(
    key: string,
    mode: Mode,
    action: Action,
    sharedOrOptions: boolean | RoomRequestOptions = false,
    extra: RoomRequestOptions = {},
  ): { floor: Floor; version: string; said: string; effects: Effect[] } {
    const options = typeof sharedOrOptions === "boolean" ? { ...extra, shared: sharedOrOptions } : sharedOrOptions;
    // The legacy Telegram receiver calls this facade without RoomRequestOptions.
    // HTTP clients are validated before reaching here and cannot submit these actions.
    const internal = action.type === "inbox" || action.type === "message-status";
    const trustedRequestId = this.trustedRequest.getStore();
    const requestId = options.requestId ?? trustedRequestId;
    const actor = options.actor ?? (trustedRequestId ? { actorId: "telegram", actorType: "connector" as const, source: "telegram", requestId } : undefined);
    const result = this.durable.act(key, mode, action, { ...options, requestId, actor, ...(internal ? { allowServerOnly: true } : {}) });
    return result;
  }

  shouldDeliver(requestId: string | undefined, key: string, mode: Mode): boolean {
    return !requestId || !this.metadata.prepare('SELECT 1 FROM delivery_claims WHERE marker=?').get(`${key}\u0000${mode}\u0000${requestId}`);
  }

  /** Persist the attempt BEFORE contacting Telegram. Unknown outcomes are never automatically resent. */
  markDelivered(requestId: string | undefined, key: string, mode: Mode): boolean {
    if (!requestId) return true;
    const marker = `${key}\u0000${mode}\u0000${requestId}`;
    return Number(this.metadata.prepare("INSERT OR IGNORE INTO delivery_claims VALUES(?,'started',?)").run(marker, Date.now()).changes) === 1;
  }

  finishDelivery(requestId: string | undefined, key: string, mode: Mode, delivered: boolean): void {
    if (!requestId) return;
    this.metadata.prepare('UPDATE delivery_claims SET status=? WHERE marker=?').run(delivered ? 'sent' : 'unconfirmed', `${key}\u0000${mode}\u0000${requestId}`);
  }

  draftHandover(key: string, mode: Mode, sharedOrOptions: boolean | RoomRequestOptions = false, extra: RoomRequestOptions = {}): string {
    return this.durable.draftHandover(key, mode, sharedOrOptions, extra);
  }

  saveHandover(key: string, mode: Mode, text: string, sharedOrOptions: boolean | RoomRequestOptions = false, extra: RoomRequestOptions = {}) {
    return this.durable.saveHandover(key, mode, text, sharedOrOptions, extra);
  }

  updateDelivery(key: string, mode: Mode, original: TeamMessage, status: MessageStatus, options: RoomRequestOptions = {}) {
    return this.durable.updateDelivery(key, mode, original, status, options);
  }

  setMenu(key: string, mode: Mode, menu: Floor["menu"], options: RoomRequestOptions = {}): void {
    this.durable.setMenu(key, mode, menu, options);
  }

  setReservations(key: string, mode: Mode, reservations: Floor["reservations"], options: RoomRequestOptions = {}): void {
    this.durable.setReservations(key, mode, reservations, options);
  }

  configureVenue(key: string, setup: VenueSetup, options: RoomRequestOptions = {}): { floor: Floor; version: string } {
    this.durable.reset(key, "floor", options);
    this.durable.reset(key, "counter");
    this.metadata.prepare("INSERT INTO venue_setups VALUES(?,?) ON CONFLICT(room_key) DO UPDATE SET payload=excluded.payload").run(key, JSON.stringify(setup));
    this.venueSetups.set(key, setup);
    return this.durable.floor(key, "floor", true);
  }

  reset(key: string, mode: Mode, options: RoomRequestOptions = {}): void { this.durable.reset(key, mode, options); }
  cleanup(now?: number): ReturnType<Durable["cleanup"]> { return this.durable.cleanup(now); }
  auditCount(): number { return this.durable.auditCount(); }
}
