// Tonight's bookings from Google Calendar: most small restaurants already keep them there (or sync
// their booking tool into it). One event per booking:
//   title        "Park x5" or "Park (5)" or "Park, 5 guests"
//   description  free lines, each optional:
//                  table: 5
//                  allergy: tree nut (severe), seat 1
//                  no gluten
//                  anniversary · VIP · regular · birthday · wheelchair
//                  anything else becomes a note ("window if possible")

import type { GuestTag, Reservation } from "../../../../shared/contract.js";
import { findAllergen, normalize } from "../../../../shared/intents.js";
import type { Fetch } from "./telegram.js";

const TAGS: [RegExp, GuestTag][] = [
  [/\bvip\b/, "vip"], [/\bregular\b/, "regular"], [/\bbirthday\b/, "birthday"], [/\banniversary\b/, "anniversary"],
  [/\b(kid|child|high chair)\b/, "kid"], [/\b(wheelchair|accessible)\b/, "accessible"], [/\bfirst (time|visit)\b/, "first"],
];

export interface CalendarEvent {
  id: string;
  summary?: string;
  description?: string;
  start?: { dateTime?: string };
  status?: string;
}

export function eventToReservation(event: CalendarEvent): Reservation | null {
  if (event.status === "cancelled" || !event.summary || !event.start?.dateTime) return null;
  const title = event.summary.trim();
  const count = /(?:x|×|\(|,)\s*(\d{1,2})\s*(?:\)|guests|people|pax)?\s*$/i.exec(title);
  const guests = count ? Number(count[1]) : 2;
  const name = (count ? title.slice(0, count.index) : title).replace(/[,(]\s*$/, "").trim() || "Guest";
  const reservation: Reservation = { id: `cal-${event.id}`, name, guests, at: Date.parse(event.start.dateTime), tags: [], restrictions: [], notes: [] };
  for (const raw of (event.description ?? "").replace(/<[^>]+>/g, "\n").split(/\n|·/)) {
    const line = raw.trim();
    if (!line) continue;
    const text = normalize(line);
    const table = /^table\s*:?\s*(\w{1,4})$/.exec(text);
    if (table) {
      reservation.table = table[1]!;
      continue;
    }
    const allergen = findAllergen(text);
    if (allergen && /\b(allerg\w*|no|free|intoleran\w*|celiac|avoid)\b/.test(text)) {
      const seat = /\bseat (\d{1,2})\b/.exec(text);
      reservation.restrictions.push({
        allergen,
        severity: /\b(severe|allerg\w*|celiac|anaphyla\w*)\b/.test(text) ? "severe" : "avoid",
        ...(seat ? { seat: Number(seat[1]) } : {}),
      });
      continue;
    }
    const tag = TAGS.find(([pattern]) => pattern.test(text));
    if (tag) {
      if (!reservation.tags.includes(tag[1])) reservation.tags.push(tag[1]);
      continue;
    }
    reservation.notes.push(line.slice(0, 80));
  }
  return reservation;
}

export interface GoogleAuth {
  accessToken?: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
}

async function accessToken(auth: GoogleAuth, fetcher: Fetch): Promise<string> {
  if (auth.refreshToken && auth.clientId && auth.clientSecret) {
    const response = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "refresh_token", refresh_token: auth.refreshToken, client_id: auth.clientId, client_secret: auth.clientSecret }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Google token ${response.status}`);
    return (await response.json() as { access_token: string }).access_token;
  }
  if (auth.accessToken) return auth.accessToken;
  throw new Error("No Google credentials");
}

/** Bookings from an hour ago to eight hours ahead, read-only (calendar.readonly scope). */
export async function loadReservations(calendarId: string, auth: GoogleAuth, now: number, fetcher: Fetch = fetch): Promise<Reservation[]> {
  const token = await accessToken(auth, fetcher);
  const query = new URLSearchParams({
    timeMin: new Date(now - 60 * 60_000).toISOString(),
    timeMax: new Date(now + 8 * 60 * 60_000).toISOString(),
    singleEvents: "true",
    orderBy: "startTime",
    maxResults: "100",
  });
  const response = await fetcher(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(calendarId)}/events?${query}`, {
    headers: { authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Google Calendar ${response.status}`);
  const body = await response.json() as { items?: CalendarEvent[] };
  return (body.items ?? []).map(eventToReservation).filter((item): item is Reservation => Boolean(item));
}
