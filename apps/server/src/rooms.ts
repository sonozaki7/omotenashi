// One floor per room. A room is either a team's shared code (every server's glasses, the host stand and
// the venue's Telegram groups see one floor) or a single device's private sample. Memory only: a restart
// returns everyone to a fresh sample, and nothing a guest said is ever written down.

import type { Action, Effect, Floor, MessageStatus, Mode, TeamMessage } from "../../../shared/contract.js";
import { apply, refresh } from "../../../shared/engine.js";
import { handoverText } from "../../../shared/handover.js";
import { sampleFloor, sampleScript, waiterFloor, withChannels } from "../../../shared/sample.js";

interface Slot {
  floor: Floor;
  startedAt: number;
  fired: number;
  version: number;
  handovers: Set<string>;
}

export interface Room {
  key: string;
  floors: Partial<Record<Mode, Slot>>;
  touchedAt: number;
  /** Shared rooms do not run the sample script: real events drive them. */
  shared: boolean;
}

export const MAX_ROOMS = 5_000;
export const IDLE_MS = 2 * 24 * 60 * 60_000;

export class Rooms {
  private readonly rooms = new Map<string, Room>();

  /**
   * @param teamChannels the team chats the venue configured (the Telegram groups). Team rooms get
   *   them on top of the practice venue's own, so a hotel's "housekeeping" group is a real channel.
   */
  constructor(private readonly clock: () => number = Date.now, private readonly teamChannels: readonly string[] = [],
    private readonly scenario: "legacy" | "harbor-table" = "legacy") {}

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
      const base = room.shared && mode === "floor" && this.scenario === "harbor-table"
        ? waiterFloor(now) : sampleFloor(mode, now);
      if (room.shared && mode === "floor" && this.scenario === "harbor-table") {
        // Only offer teams with a real destination. The practice-only Host alias is not another group.
        base.channels = base.channels.filter((channel) => this.teamChannels.includes(channel.id));
        const lead = base.channels.find((channel) => channel.id === "manager");
        if (lead) lead.name = "Floor lead / Mei";
      }
      const floor = room.shared ? withChannels(base, this.teamChannels) : base;
      slot = { floor: refresh(floor, now), startedAt: now, fired: 0, version: 1, handovers: new Set() };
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
    return { floor: slot.floor, version: `${slot.version}`, said: result.said, effects: result.effects };
  }

  draftHandover(key: string, mode: Mode, shared: boolean): string {
    const { floor, handovers } = this.slot(this.room(key, shared), mode);
    // Previous summaries are still visible in the inbox, but must not get pasted into each new one.
    return handoverText({ ...floor, messages: floor.messages.filter((message) => !handovers.has(message.id)) });
  }

  saveHandover(key: string, mode: Mode, text: string, shared: boolean) {
    const result = this.act(key, mode, { type: "message", channel: "manager", text }, shared);
    const handovers = this.rooms.get(key)?.floors[mode]?.handovers;
    const id = result.effects.find((effect) => effect.kind === "message")?.id;
    if (handovers && id) {
      const visible = new Set(result.floor.messages.map((message) => message.id));
      for (const older of handovers) if (!visible.has(older)) handovers.delete(older);
      handovers.add(id);
    }
    return result;
  }

  /** An async send may finish after a sample was reset or the message was evicted. */
  updateDelivery(key: string, mode: Mode, original: TeamMessage, status: MessageStatus) {
    const room = this.rooms.get(key);
    const current = room?.floors[mode]?.floor.messages.find((item) => item.id === original.id && item.dir === "out");
    if (!room || !current || current.at !== original.at || current.text !== original.text || current.channel !== original.channel) return;
    this.act(key, mode, { type: "message-status", id: original.id, status }, room.shared);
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
