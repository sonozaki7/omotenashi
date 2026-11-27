// Where the floor comes from. Two sources, one interface:
//   SampleSource  runs the engine on the device with a scripted service (no network, works anywhere).
//   CloudSource   the shared floor on Omotenashi Cloud: the kitchen (Telegram), the host stand and every
//                 server's glasses see the same tables, and voice goes to the server's Whisper.

import type { Action, Floor, Link, Mode } from "../../../shared/contract";
import { apply, refresh } from "../../../shared/engine";
import type { Intent } from "../../../shared/intents";
import { sampleFloor, sampleScript } from "../../../shared/sample";

export interface Heard {
  text: string;
  intent?: Intent | null;
}

export interface FloorSource {
  readonly link: Link;
  floor(): Floor;
  start(onFloor: (floor: Floor) => void): void;
  stop(): void;
  /** The glasses already applied it locally (optimistic); the source makes it real. */
  act(action: Action, optimistic: Floor): Promise<void>;
  /** `room` = an utterance from the open mic (hands-free); `ptt` = the ring's push-to-talk. */
  voice(pcm: Uint8Array, context: { table?: string; seat?: number }, purpose?: "ptt" | "room"): Promise<Heard>;
  setMode(mode: Mode): Promise<Floor>;
  restart(): Promise<Floor>;
}

/** Phrases the sample "hears" when there is no speech-to-text: they walk through the demo story. */
export const SAMPLE_PHRASES: Record<Mode, string[]> = {
  floor: [
    "table seven needs a refill",
    "table four seat two is allergic to shellfish",
    "does the clam chowder have dairy",
    "eighty six the pecan pie",
    "table five party of five",
  ],
  counter: [
    "seat three no shellfish severe",
    "does the uni have shellfish",
    "seat four proposing at dessert bring a candle",
    "next course",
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

  constructor(private mode: Mode, private readonly clock: () => number = Date.now) {
    this.startedAt = clock();
    this.current = refresh(sampleFloor(mode, this.startedAt), this.startedAt);
  }

  floor(): Floor {
    return this.current;
  }

  start(onFloor: (floor: Floor) => void): void {
    this.listener = onFloor;
    this.stop();
    this.timer = setInterval(() => this.tick(), 1000);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  /** Fire due script steps; refresh timers once a minute boundary passes. */
  tick(now = this.clock()): void {
    const script = sampleScript(this.mode);
    let changed = false;
    while (this.fired < script.length && now - this.startedAt >= script[this.fired]!.at) {
      this.current = apply(this.current, script[this.fired]!.action, now).floor;
      this.fired += 1;
      changed = true;
    }
    const minuteTurned = Math.floor(now / 60_000) !== Math.floor(this.current.now / 60_000);
    if (changed || minuteTurned) {
      this.current = refresh(this.current, now);
      this.listener?.(this.current);
    } else {
      this.current = { ...this.current, now };
    }
  }

  async act(_action: Action, optimistic: Floor): Promise<void> {
    this.current = optimistic;
  }

  async voice(_pcm: Uint8Array, _context: unknown, purpose: "ptt" | "room" = "ptt"): Promise<Heard> {
    // The sample has no speech-to-text; only push-to-talk gets a scripted phrase.
    if (purpose === "room") return { text: "" };
    const list = SAMPLE_PHRASES[this.mode];
    const text = list[this.phrase % list.length]!;
    this.phrase += 1;
    await new Promise((resolve) => setTimeout(resolve, 700));
    return { text };
  }

  async setMode(mode: Mode): Promise<Floor> {
    this.mode = mode;
    return this.restart();
  }

  async restart(): Promise<Floor> {
    this.startedAt = this.clock();
    this.fired = 0;
    this.phrase = 0;
    this.current = refresh(sampleFloor(this.mode, this.startedAt), this.startedAt);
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
  readonly link: Link = "live";
  private current: Floor;
  private timer: ReturnType<typeof setInterval> | undefined;
  private listener: ((floor: Floor) => void) | undefined;
  private version = "";

  constructor(private readonly base: string, private readonly device: string, private mode: Mode, initial: Floor, private readonly room?: string) {
    this.current = initial;
  }

  static async connect(base: string, device: string, mode: Mode, room?: string): Promise<CloudSource> {
    const source = new CloudSource(base, device, mode, refresh(sampleFloor(mode, Date.now())), room);
    await source.pull();
    return source;
  }

  private headers(extra: Record<string, string> = {}): Record<string, string> {
    return { "x-omotenashi-device": this.device, ...(this.room ? { "x-omotenashi-room": this.room } : {}), ...extra };
  }

  private async pull(): Promise<boolean> {
    const response = await fetch(`${this.base}/api/floor?mode=${this.mode}`, { headers: this.headers(), signal: AbortSignal.timeout(6000) });
    if (!response.ok) throw new Error(`floor ${response.status}`);
    const body = await response.json() as { floor: Floor; version: string };
    if (body.version === this.version) return false;
    this.version = body.version;
    this.current = refresh(body.floor, Date.now());
    return true;
  }

  floor(): Floor {
    return this.current;
  }

  start(onFloor: (floor: Floor) => void): void {
    this.listener = onFloor;
    this.stop();
    this.timer = setInterval(() => {
      void this.pull().then((changed) => {
        if (changed) this.listener?.(this.current);
      }).catch(() => undefined);
    }, 2500);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = undefined;
  }

  async act(action: Action, optimistic: Floor): Promise<void> {
    this.current = optimistic;
    const response = await fetch(`${this.base}/api/action?mode=${this.mode}`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/json" }),
      body: JSON.stringify({ action }),
      signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(`action ${response.status}`);
    const body = await response.json() as { floor: Floor; version: string };
    this.version = body.version;
    this.current = refresh(body.floor, Date.now());
    this.listener?.(this.current);
  }

  async voice(pcm: Uint8Array, context: { table?: string; seat?: number }, purpose: "ptt" | "room" = "ptt"): Promise<Heard> {
    const query = new URLSearchParams({ mode: this.mode, purpose });
    if (context.table) query.set("table", context.table);
    if (context.seat) query.set("seat", String(context.seat));
    const response = await fetch(`${this.base}/api/voice?${query}`, {
      method: "POST",
      headers: this.headers({ "content-type": "application/octet-stream" }),
      body: new Blob([pcm as BlobPart]),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`voice ${response.status}`);
    return await response.json() as Heard;
  }

  async setMode(mode: Mode): Promise<Floor> {
    this.mode = mode;
    this.version = "";
    await this.pull();
    return this.current;
  }

  async restart(): Promise<Floor> {
    await fetch(`${this.base}/api/reset?mode=${this.mode}`, { method: "POST", headers: this.headers() });
    this.version = "";
    await this.pull();
    return this.current;
  }
}
