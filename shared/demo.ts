// A fictional business and staff-authored scenario. These are normalized demo records,
// not captured customer data or a claim of a live vendor connection.
export const DEMO = {
  venue: "Harbor Table",
  location: "Yokohama",
  description: "A fictional neighbourhood bistro with eight tables",
  wearer: "Aya",
  wearerRole: "New waiter, first Friday shift",
  mentor: "Mei",
  mentorRole: "Floor lead",
  chef: "Ken",
  bar: "Jun",
  focusTable: "4",
  focusSeat: 2,
  focusGuest: "Dana Rivera",
  premise: "Help Aya serve a new guest, learn a preference and get a clear answer from the team.",
  sources: [
    { id: "booking", name: "TableCheck", label: "Booking snapshot", detail: "Fictional reservations and guest-reported requests; host confirms the person and seat.", status: "Simulated import" },
    { id: "guide", name: "Notion", label: "Venue menu & guide", detail: "Manager-maintained menu, ingredients and service steps; kitchen verifies dietary questions.", status: "Demo venue records" },
    { id: "team", name: "Telegram", label: "Team rooms", detail: "Kitchen, bar, floor lead and manager; receipts and replies in this demo are simulated.", status: "Simulated messages" },
    { id: "guest", name: "Guest / waiter", label: "Learned this shift", detail: "An explicit voice or typed note, previewed before saving. Never an inferred preference.", status: "Captured in the app" },
  ],
  variations: [
    { id: "first-shift", title: "First shift", detail: "A booked party, an unfamiliar dish and one request to the kitchen." },
    { id: "regular", title: "Returning guest", detail: "Recorded preferences are available; confirm they still apply." },
    { id: "walk-in", title: "Walk-in / unknown", detail: "No booking or saved preferences. Ask, then record only what the guest tells you." },
    { id: "busy-service", title: "Busy service", detail: "Several tables need attention; acknowledge tasks and coordinate a handoff." },
  ],
} as const;
