// A shift handover in plain text: what the manager, or the next person on the counter, needs to know.
// Built from the floor alone, so it is deterministic. Omotenashi Cloud may ask Claude to tighten the
// wording; this is the fallback, and the version practice mode sends.

import { ALLERGEN_NAME, type Floor, type Seat } from "./contract.js";
import { channelById, dishName } from "./engine.js";

/** At most this many notes go into a handover (newest kept, shown oldest first). */
const HANDOVER_NOTES = 8;

function severeLine(seat: Seat): string | undefined {
  const severe = seat.restrictions.filter((item) => item.severity === "severe");
  if (severe.length === 0) return undefined;
  return severe.map((item) => ALLERGEN_NAME[item.allergen].toLowerCase()).join(", ");
}

export function handoverText(floor: Floor): string {
  const lines: string[] = [`Handover: ${floor.venue.name}, ${floor.venue.section}`];

  if (floor.mode === "counter") {
    const counter = floor.tables[0];
    const course = floor.courses[floor.course];
    if (course) lines.push(`Course ${floor.course + 1}/${floor.courses.length}: ${dishName(floor, course.dish)}`);
    const eating = (counter?.seats ?? []).filter((seat) => !seat.done).map((seat) => `S${seat.n}`);
    if (eating.length > 0 && eating.length < (counter?.seats.length ?? 0)) lines.push(`Still eating: ${eating.join(", ")}`);
    for (const seat of counter?.seats ?? []) {
      const severe = severeLine(seat);
      const swaps = Object.entries(seat.swaps).map(([courseId, dishId]) => {
        const original = floor.courses.find((item) => item.id === courseId)?.dish;
        return `${dishName(floor, original)} > ${dishName(floor, dishId)}`;
      });
      if (!severe && swaps.length === 0) continue;
      lines.push(`S${seat.n}${seat.name ? ` ${seat.name}` : ""}: ${[severe ? `${severe} (severe)` : "", ...swaps].filter(Boolean).join("; ")}`);
    }
  } else {
    const busy = floor.tables.filter((table) => table.state !== "open" && table.state !== "dirty");
    const waiting = floor.tables.filter((table) => table.orders.some((line) => line.status === "sent" || line.status === "firing" || line.status === "up"));
    const checks = floor.tables.filter((table) => table.state === "check");
    lines.push(`Tables: ${busy.length} seated, ${waiting.length} waiting on food, ${checks.length} on the check`);
    for (const table of floor.tables) {
      const drafts = table.orders.filter(line => line.status === "draft");
      if (drafts.length) lines.push(`T${table.label}: draft NOT sent: ${drafts.map(line => `${line.seat ? `S${line.seat} ` : ""}${dishName(floor, line.dish)}`).join(", ")}`);
      const severe = table.seats
        .map((seat) => ({ seat, line: severeLine(seat) }))
        .filter((item): item is { seat: Seat; line: string } => Boolean(item.line));
      if (severe.length === 0 || table.state === "open") continue;
      lines.push(`T${table.label}: ${severe.map((item) => `S${item.seat.n} ${item.line} (severe)`).join("; ")}`);
    }
  }

  const out = floor.menu.filter((dish) => dish.out).map((dish) => dish.short);
  if (out.length > 0) lines.push(`86: ${out.join(", ")}`);

  const notes = floor.notes.slice(0, HANDOVER_NOTES).reverse();
  for (const note of notes) {
    const table = note.table ? floor.tables.find((item) => item.id === note.table) : undefined;
    const where = !table
      ? "Shift"
      : floor.mode === "counter"
        ? (note.seat === undefined ? "Counter" : `S${note.seat}`)
        : `T${table.label}${note.seat !== undefined ? ` S${note.seat}` : ""}`;
    lines.push(`Note, ${where}: ${note.text}`);
  }

  const open = floor.messages.filter((message) =>
    (message.dir === "in" && !message.read) || (message.dir === "out" && !message.resolved));
  for (const message of open.slice(0, 4).reverse()) {
    const channel = channelById(floor, message.channel)?.name ?? message.channel;
    lines.push(message.dir === "in"
      ? `Unread from ${channel}: ${message.text}`
      : message.status === "seen" ? `Seen by ${channel}; follow-up still open: ${message.text}` : `Not yet seen by ${channel}: ${message.text}`);
  }

  return lines.join("\n");
}
