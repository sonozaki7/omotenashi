// One floor per room. A room is either a team's shared code (every server's glasses, the host stand and
// the kitchen's Telegram see one floor) or a single device's private sample. Memory only: a restart
// returns everyone to a fresh sample, and nothing a guest said is ever written down.

import type { Action, Effect, Floor, Mode } from "../../../shared/contract.js";
import { apply, refresh } from "../../../shared/engine.js";
import { sampleFloor, sampleScript } from "../../../shared/sample.js";

export interface Room {
  key: string;
  floors: Partial<Record<Mode, { floor: Floor; startedAt: number; fired: number; version: number }>>;
  touchedAt: number;
  /** Shared rooms do not run the sample script: real events drive them. */
  shared: boolean;
}

export const MAX_ROOMS = 5_000;
export const IDLE_MS = 2 * 24 * 60 * 60_000;

export class Rooms {
  private readonly rooms = new Map<string, Room>();
  /** Called with every effect a change produced (the Telegram kitchen channel listens). */
  onEffects: (room: string, effects: Effect[]) => void = () => undefined;

  constructor(private readonly clock: () => number = Date.now) {}

  get size(): number {
    return this.rooms.size;
  }

  room(key: string, shared: boolean): Room {
    let room = this.rooms.get(key);
    if (!room) {
      if (this.rooms.size >= MAX_ROOMS) this.evict();
      room = { key, floors: {}, touchedAt: this.clock(), shared };
      this.rooms.set(key, room);
    }
    room.touchedAt = this.clock();
    return room;
  }

  private evict() {
    const now = this.clock();
    for (const [key, room] of this.rooms) if (now - room.touchedAt > IDLE_MS) this.rooms.delete(key);
    if (this.rooms.size >= MAX_ROOMS) {
      const oldest = [...this.rooms.values()].sort((a, b) => a.touchedAt - b.touchedAt)[0];
      if (oldest) this.rooms.delete(oldest.key);
    }
  }

  private slot(room: Room, mode: Mode) {
    let slot = room.floors[mode];
    const now = this.clock();
    if (!slot) {
      slot = { floor: refresh(sampleFloor(mode, now), now), startedAt: now, fired: 0, version: 1 };
      room.floors[mode] = slot;
    }
    // Private samples play their script on read, so a device that polls sees the service move.
    if (!room.shared) {
      const script = sampleScript(mode);
      while (slot.fired < script.length && now - slot.startedAt >= script[slot.fired]!.at) {
        slot.floor = apply(slot.floor, script[slot.fired]!.action, slot.startedAt + script[slot.fired]!.at).floor;
        slot.fired += 1;
        slot.version += 1;
      }
    }
    const minute = Math.floor(now / 60_000) !== Math.floor(slot.floor.now / 60_000);
    slot.floor = refresh(slot.floor, now);
    if (minute) slot.version += 1;
    return slot;
  }

  floor(key: string, mode: Mode, shared = false): { floor: Floor; version: string } {
    const slot = this.slot(this.room(key, shared), mode);
    return { floor: slot.floor, version: `${slot.version}` };
  }

  act(key: string, mode: Mode, action: Action, shared = false): { floor: Floor; version: string; said: string; effects: Effect[] } {
    const slot = this.slot(this.room(key, shared), mode);
    const result = apply(slot.floor, action, this.clock());
    slot.floor = result.floor;
    slot.version += 1;
    if (result.effects.length) this.onEffects(key, result.effects);
    return { floor: slot.floor, version: `${slot.version}`, said: result.said, effects: result.effects };
  }

  /** Replace the menu (from Notion) for a room. Orders keep their dish ids. */
  setMenu(key: string, mode: Mode, menu: Floor["menu"]) {
    const slot = this.slot(this.room(key, true), mode);
    slot.floor = refresh({ ...slot.floor, menu }, this.clock());
    slot.version += 1;
  }

  /** Replace tonight's bookings (from Google Calendar) for a room. */
  setReservations(key: string, mode: Mode, reservations: Floor["reservations"]) {
    const slot = this.slot(this.room(key, true), mode);
    const arrived = new Set(slot.floor.reservations.filter((item) => item.arrived).map((item) => item.id));
    slot.floor = refresh({ ...slot.floor, reservations: reservations.map((item) => ({ ...item, arrived: arrived.has(item.id) || item.arrived })) }, this.clock());
    slot.version += 1;
  }

  reset(key: string, mode: Mode) {
    const room = this.rooms.get(key);
    if (room) delete room.floors[mode];
  }
}
