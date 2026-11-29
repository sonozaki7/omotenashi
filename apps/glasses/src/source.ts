// Where the floor comes from. Two sources, one interface:
//   SampleSource  runs the engine on the device with a scripted service (no network, works anywhere).
//   CloudSource   the shared floor on Omotenashi Cloud: the kitchen (Telegram), the host stand and every
//                 server's glasses see the same tables, and voice goes to the server's Whisper.

import type { Action, Floor, Link, Mode } from "../../../shared/contract";
import { apply, channelById, refresh } from "../../../shared/engine";
import { handoverText } from "../../../shared/handover";
import { sampleFloor, sampleScript, waiterFloor, waiterScript } from "../../../shared/sample";

export type WaiterVariation = "first-shift" | "regular" | "walk-in" | "busy-service";

export interface Heard {
  text: string;
}

export interface Handover {
  text: string;
  channel: string;
  posted: boolean;
  via: "claude" | "rules";
}

export interface FloorSource {
  readonly link: Link;
  floor(): Floor;
  start(onFloor: (floor: Floor) => void): void;
  stop(): void;
  /** The glasses already applied it locally (optimistic); the source makes it real. */
  act(action: Action, optimistic: Floor): Promise<void>;
  /** `room` = an utterance from the open mic (hands-free); `ptt` = the ring's push-to-talk. */
  voice(pcm: Uint8Array, context: { table?: string; seat?: number; channel?: string }, purpose?: "ptt" | "room"): Promise<Heard>;
  handover(): Promise<Handover>;
  setMode(mode: Mode): Promise<Floor>;
  restart(): Promise<Floor>;
}

/** Authenticated customer team access. Room codes remain a separate, demo-only path. */
export interface CustomerTeamSession {
  token: string;
  workspaceId: string;
}

/** Phrases the sample "hears" when there is no speech-to-text: they walk through the demo story. */
const SAMPLE_PHRASES: Record<Mode, string[]> = {
  floor: [
    "tell the kitchen salmon for table four",
    "note table four prefers the window booth",
    "message the host table five is open",
    "shift note refill the coffee station",
  ],
  counter: [
    "tell the back two more uni for seat five",
    "note seat three prefers less rice",
    "message the manager walk-in for two at 8:30?",
    "shift note reorder nori before tomorrow",
  ],
};

export class SampleSource implements FloorSource {
  readonly link: Link = "sample";
  private current: Floor;
  private startedAt: number;
  private fired = 0;
  private timer: ReturnType<typeof setInterval> | undefined;
  private listener: ((floor: Floor) => void) | undefined;
  private phrase = 0;
  private readonly demoReplies = new Map<string, string>();
  private readonly handovers = new Set<string>();

  constructor(private mode: Mode, private readonly clock: () => number = Date.now, private variation?: WaiterVariation) {
    this.startedAt = clock();
    this.current = refresh(mode === "floor" && variation ? waiterFloor(this.startedAt, variation) : sampleFloor(mode, this.startedAt), this.startedAt);
  }

  floor(): Floor {
    return this.current;
  }

  start(onFloor: (floor: Floor) => void): void {
    this.stop();
    this.listener = onFloor;
    this.timer = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.listener = undefined;
  }

  /** Fire due script steps; refresh timers once a minute boundary passes. */
  tick(now = this.clock()): void {
    const script = this.mode === "floor" && this.variation ? waiterScript(this.variation) : sampleScript(this.mode);
    const minuteTurned = Math.floor(now / 60_000) !== Math.floor(this.current.now / 60_000);
    let changed = false;
    while (this.fired < script.length && now - this.startedAt >= script[this.fired]!.at) {
      this.current = apply(this.current, script[this.fired]!.action, now).floor;
      this.fired += 1;
      changed = true;
    }
    for (const message of this.current.messages) {
      if (message.dir !== "out") continue;
      const age = now - message.at;
      if (age >= 5_000 && (message.status === "sent" || message.status === "pending")) {
        this.current = apply(this.current, { type: "message-status", id: message.id, status: "seen" }, now).floor;
        changed = true;
      } else if (age >= 1_000 && message.status === "pending") {
        this.current = apply(this.current, { type: "message-status", id: message.id, status: "sent" }, now).floor;
        changed = true;
      }
      const reply = this.demoReplies.get(message.id);
      if (age >= 7_000 && reply) {
        this.demoReplies.delete(message.id);
        const room = channelById(this.current, message.channel);
        this.current = apply(this.current, { type: "inbox", channel: message.channel, text: reply, from: room?.name, table: message.table, seat: message.seat }, now).floor;
        changed = true;
      }
    }
    for (const id of this.demoReplies.keys()) if (!this.current.messages.some((message) => message.id === id)) this.demoReplies.delete(id);
    if (changed || minuteTurned) {
      this.current = refresh(this.current, now);
      this.listener?.(this.current);
    } else {
      this.current = { ...this.current, now };
    }
  }

  async act(action: Action, optimistic: Floor): Promise<void> {
    const id = optimistic.messages[0]?.id;
    if (action.type === "message" && id && !this.current.messages.some((message) => message.id === id)) {
      const where = action.table ? `table ${action.table}` : "your request";
      const reply = !this.variation ? "Got it, thanks."
        : action.channel === "kitchen" && /dairy|allerg|shellfish|gluten/i.test(action.text)
          ? "Ken: Checking ingredients and shared prep. Please wait for confirmation."
          : action.channel === "kitchen" && /dressing/i.test(action.text)
            ? `Ken: Dressing on the side for ${where}. Request received.`
            : action.channel === "host" ? `Mei: I am coming to ${where}. Stay with the guests.`
              : action.channel === "bar" ? `Jun: Drinks request for ${where} received.`
                : "Request acknowledged. I will check and follow up.";
      this.demoReplies.set(id, reply);
    }
    this.current = optimistic;
  }

  replace(floor: Floor): void {
    this.current = floor;
  }

  async handover(): Promise<Handover> {
    const channel = channelById(this.current, "manager");
    if (!channel) throw new Error("No manager chat");
    const active = new Set(this.current.messages.map((message) => message.id));
    for (const id of this.handovers) if (!active.has(id)) this.handovers.delete(id);
    const text = handoverText({ ...this.current, messages: this.current.messages.filter((message) => !this.handovers.has(message.id)) });
    const action: Action = { type: "message", channel: channel.id, text };
    this.current = apply(this.current, action, this.clock()).floor;
    const id = this.current.messages[0]?.id;
    if (id) this.handovers.add(id);
    this.listener?.(this.current);
    return { text, channel: channel.id, posted: false, via: "rules" };
  }

  async voice(_pcm: Uint8Array, context: { channel?: string }, purpose: "ptt" | "room" = "ptt"): Promise<Heard> {
    // The sample has no speech-to-text; only push-to-talk gets a scripted phrase.
    if (purpose === "room") return { text: "" };
    const list = SAMPLE_PHRASES[this.mode];
    const text = context.channel ? "Can you check availability for two at 8:30?" : list[this.phrase % list.length]!;
    this.phrase += 1;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return { text };
  }

  async setMode(mode: Mode): Promise<Floor> {
    this.mode = mode;
    return this.restart();
  }

  async setVariation(variation: WaiterVariation): Promise<Floor> {
    this.variation = variation;
    this.mode = "floor";
    return this.restart();
  }

  async restart(): Promise<Floor> {
    this.startedAt = this.clock();
    this.fired = 0;
    this.phrase = 0;
    this.demoReplies.clear();
    this.handovers.clear();
    this.current = refresh(this.mode === "floor" && this.variation ? waiterFloor(this.startedAt, this.variation) : sampleFloor(this.mode, this.startedAt), this.startedAt);
    return this.current;
  }
}

/** A stable per-install id so the cloud keeps one floor per device in sample mode. */
export function deviceId(storage: Pick<Storage, "getItem" | "setItem"> | undefined): string {
  try {
    const existing = storage?.getItem("omotenashi.device");
    if (existing) return existing;
    const id = Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => byte.toString(16).padStart(2, "0")).join("");
    storage?.setItem("omotenashi.device", id);
    return id;
  } catch {
    return "anonymous";
  }
}

export class CloudSource implements FloorSource {
  private telegramConfigured = false;
  get link(): Link { return this.telegramConfigured ? "live" : "cloud"; }
  private current: Floor;
  private timer: ReturnType<typeof setInterval> | undefined;
  private listener: ((floor: Floor) => void) | undefined;
  private version = "";
  private writes: Promise<unknown> = Promise.resolve();
  private writing = 0;
  private polling = false;
  private revision = 0;
  get isCustomerTeam(): boolean { return Boolean(this.customer); }

  private enqueue<T>(write: () => Promise<T>): Promise<T> {
    this.writing++;
    const result = this.writes.then(() => {
      this.revision++;
      return write();
    });
    this.writes = result.catch(() => undefined).finally(() => { this.writing--; });
    return result;
  }

  constructor(
    private readonly base: string,
    private readonly device: string,
    private mode: Mode,
    initial: Floor,
    private readonly room?: string,
    private readonly customer?: CustomerTeamSession,
  ) {
    this.current = initial;
  }

  static async connect(base: string, device: string, mode: Mode, room?: string, customer?: CustomerTeamSession): Promise<CloudSource> {
    const source = new CloudSource(base, device, mode, refresh(sampleFloor(mode, Date.now())), room, customer);
    await source.pull();
    return source;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return {
      "x-omotenashi-device": this.device,
      ...(this.room ? { "x-omotenashi-room": this.room } : {}),
      ...(this.customer ? { Authorization: `Bearer ${this.customer.token}`, "x-product-workspace": this.customer.workspaceId } : {}),
      ...extra,
    };
  }

  private floorUrl(): string {
    const query = new URLSearchParams({ mode: this.mode });
    if (this.customer) query.set("workspace", this.customer.workspaceId);
    return `${this.base}/api/floor?${query}`;
  }

  private async pull(): Promise<boolean> {
    const revision = this.revision;
    const response = await fetch(this.floorUrl(), { headers: this.headers(), signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error(`floor ${response.status}`);
    const body = await response.json() as { floor: Floor; version: string; connection?: { telegram: string } };
    if (revision !== this.revision) return false;
    const configured = body.connection?.telegram === "configured";
    const connectionChanged = configured !== this.telegramConfigured;
    this.telegramConfigured = configured;
    if (body.version === this.version) return connectionChanged;
    this.version = body.version;
    this.current = refresh(body.floor, Date.now());
    return true;
  }

  floor(): Floor {
    return this.current;
  }

  start(onFloor: (floor: Floor) => void): void {
    this.stop();
    this.listener = onFloor;
    this.timer = setInterval(() => {
      if (this.writing || this.polling) return;
      this.polling = true;
      void this.pull().then((changed) => {
        if (changed) this.listener?.(this.current);
      }).catch(() => undefined).finally(() => { this.polling = false; });
    }, 2500);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
    this.listener = undefined;
    this.revision++;
  }

  act(action: Action, _optimistic: Floor): Promise<void> {
    return this.enqueue(async () => {
      // One key is created for this logical action. If the request times out after the server
      // accepted it, pull is safe; reposting with a new key would duplicate a customer message.
      const requestKey = `action-${crypto.randomUUID()}`;
      try {
        const query = new URLSearchParams({ mode: this.mode });
        if (this.customer) query.set("workspace", this.customer.workspaceId);
        const response = await fetch(`${this.base}/api/action?${query}`, {
          method: "POST",
          headers: this.headers({ "content-type": "application/json", "x-idempotency-key": requestKey, ...(this.version ? { "if-match": this.version } : {}) }),
          body: JSON.stringify({ action }),
          signal: AbortSignal.timeout(6000),
        });
        if (!response.ok) throw new Error(`action ${response.status}`);
        const body = await response.json() as { floor: Floor; version: string };
        this.version = body.version;
        this.current = refresh(body.floor, Date.now());
        this.listener?.(this.current);
      } catch (error) {
        // The POST may have succeeded before timing out. Refresh; do not duplicate it.
        try { await this.pull(); } catch { /* the last known floor is safer than an unconfirmed write */ }
        this.listener?.(this.current);
        throw error;
      }
    });
  }

  async voice(pcm: Uint8Array, context: { table?: string; seat?: number; channel?: string }, purpose: "ptt" | "room" = "ptt"): Promise<Heard> {
    const query = new URLSearchParams({ mode: this.mode, purpose });
    if (this.customer) query.set("workspace", this.customer.workspaceId);
    if (context.table) query.set("table", context.table);
    if (context.seat) query.set("seat", String(context.seat));
    if (context.channel) query.set("channel", context.channel);
    const response = await fetch(`${this.base}/api/voice?${query}`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/octet-stream" }),
      body: new Blob([pcm as BlobPart]),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`voice ${response.status}`);
    return await response.json() as Heard;
  }

  handover(): Promise<Handover> {
    return this.enqueue(async () => {
      const requestKey = `handover-${crypto.randomUUID()}`;
      const query = new URLSearchParams({ mode: this.mode });
      if (this.customer) query.set("workspace", this.customer.workspaceId);
      const response = await fetch(`${this.base}/api/handover?${query}`, {
        method: "POST",
        headers: this.headers({ "content-type": "application/json", "x-idempotency-key": requestKey, ...(this.version ? { "if-match": this.version } : {}) }),
        body: "{}",
        signal: AbortSignal.timeout(30_000),
      });
      if (!response.ok) throw new Error(`handover ${response.status}`);
      const result = await response.json() as Handover;
      // A failed refresh does not mean posting failed. The next regular pull can catch up.
      try {
        if (await this.pull()) this.listener?.(this.current);
      } catch { /* regular polling retries the read, not the send */ }
      return result;
    });
  }

  setMode(mode: Mode): Promise<Floor> {
    return this.enqueue(async () => {
      const previous = { mode: this.mode, version: this.version };
      this.mode = mode;
      this.version = "";
      try {
        await this.pull();
      } catch (error) {
        this.mode = previous.mode;
        this.version = previous.version;
        throw error;
      }
      return this.current;
    });
  }

  restart(): Promise<Floor> {
    return this.enqueue(async () => {
      const requestKey = `reset-${crypto.randomUUID()}`;
      const query = new URLSearchParams({ mode: this.mode });
      if (this.customer) query.set("workspace", this.customer.workspaceId);
      const response = await fetch(`${this.base}/api/reset?${query}`, {
        method: "POST", headers: this.headers({ "x-idempotency-key": requestKey, ...(this.version ? { "if-match": this.version } : {}) }), signal: AbortSignal.timeout(6000),
      });
      if (!response.ok) throw new Error(`reset ${response.status}`);
      this.version = "";
      await this.pull();
      return this.current;
    });
  }
}
