import type { Mode, Table, TableState } from "./contract.js";

interface CoachCard {
  title: string;
  what: string;
  say?: string;
  why?: string;
}

export const DINER_STEPS = [
  { title: "Seat", what: "Greet the party and check the table is ready.", say: "Welcome in. How many today?", why: "Confirm accessibility needs before seating." },
  { title: "Take order", what: "Offer drinks, confirm allergies, then read the order back.", say: "Any allergies we should tell the kitchen about?", why: "Repeat the dish and seat to catch mistakes." },
  { title: "Run food", what: "Check the plate and seat before leaving the pass.", say: "Grilled salmon for you. Anything else?", why: "Ask the kitchen before serving a plate with a dietary hold." },
  { title: "Check in", what: "Check back after a few bites. Refill without interrupting.", say: "How is everything tasting?", why: "Catch problems while the kitchen can still fix them." },
  { title: "Take payment", what: "Ask how the guests want to pay and return promptly.", say: "Whenever you're ready. Together or separate?", why: "Never announce the amount across the room." },
  { title: "Reset", what: "Once guests leave, clear, wipe and reset the table.", say: "Thanks for coming in!", why: "Tell the host only when the table is clean and ready." },
] satisfies CoachCard[];

const DINER_NEXT: Record<TableState, number> = { open: 0, seated: 1, ordered: 2, eating: 3, check: 4, paid: 5, dirty: 5 };
export function dinerStep(table: Table): number {
  return table.state === "eating" && table.requests.some((request) => request.kind === "check") ? 4 : DINER_NEXT[table.state];
}

const OMAKASE_STEPS: CoachCard[] = [
  { title: "Welcome", what: "Greet guests, offer an oshibori and confirm each seat's restrictions.", say: "Irasshaimase. May I confirm your allergy before we begin?", why: "Do not rely on a booking note alone." },
  { title: "Opening bite", what: "Set down the sakizuke, a small starter, and introduce the menu.", say: "We will begin with monkfish liver and ponzu.", why: "A short description helps first-timers relax." },
  { title: "Serve nigiri", what: "Shape one bite at a time. Name the fish and indicate if it is seasoned.", say: "Kombu-cured fluke. It's already seasoned.", why: "Serve as soon as it is shaped so rice and topping are at their best." },
  { title: "Read the counter", what: "Check who's eating, confirm the next course's swaps and pace the release.", say: "Please take your time. The next piece can wait.", why: "Do not let the fastest guest set everyone's pace." },
  { title: "Close", what: "Offer tea and the final bite, then thank each guest.", say: "Arigato gozaimashita.", why: "Record preferences discreetly after service." },
];

const ETIQUETTE: CoachCard[] = [
  { title: "A dietary hold", what: "Stop the plate. Confirm ingredients and shared tools with the chef.", say: "Let me check with the kitchen before I serve that.", why: "No icon or menu list guarantees no cross-contact." },
  { title: "Nigiri at the counter", what: "Hands or chopsticks are fine. If the piece is seasoned, suggest trying it as served.", say: "This piece already has sauce. Please try it as it is.", why: "Give a helpful hint, not a test of manners." },
  { title: "The oshibori", what: "Offer the small hand towel at the start and replace it if needed.", why: "It's for hands, not for wiping the counter." },
  { title: "Privacy", what: "Confirm restrictions or special occasions quietly with the guest.", why: "Don't call sensitive details across the room." },
];

const GLOSSARY: CoachCard[] = [
  { title: "Shari", what: "Seasoned sushi rice. Keep the shape light rather than packing it tight." },
  { title: "Neta", what: "The topping on the rice, such as fish, omelette or seafood." },
  { title: "Nikiri", what: "Seasoned soy sauce brushed on by the chef. Explain that extra dipping may not be needed." },
  { title: "Gari", what: "Pickled ginger. Offer it between pieces to refresh the palate." },
  { title: "Agari", what: "Sushi-shop term for tea, often served toward the end." },
  { title: "Oshibori", what: "Small damp towel for cleaning hands before eating." },
  { title: "Aburi", what: "A quick sear. The surface is cooked; the center may stay raw." },
  { title: "Zuke", what: "A soy-seasoned marinade, classically used with lean tuna." },
  { title: "Kobujime", what: "Curing between sheets of kombu kelp. It firms the fish and adds savoriness." },
  { title: "Okimari", what: "A set selection, rather than ordering each piece separately." },
  { title: "Omakase", what: "Leaving the selection to the chef. Dietary restrictions still matter." },
  { title: "Itamae", what: "The chef working at the cutting board; often the sushi chef at the counter." },
  { title: "Sabi-nuki", what: "Without wasabi. Confirm the right seat before shaping the piece." },
  { title: "Murasaki", what: "Sushi-shop shorthand for soy sauce. It does not mean gluten-free." },
  { title: "Gunkan", what: "A seaweed-wrapped cup of rice for loose toppings such as uni or roe." },
  { title: "Tsume", what: "A reduced, sweet-savory glaze, often brushed onto simmered conger eel." },
];

const PHRASES: CoachCard[] = [
  { title: "Irasshaimase", what: "Welcome! Use it as guests arrive.", say: "ee-rah-shah-ee-mah-seh" },
  { title: "Omatase shimashita", what: "Thank you for waiting. Use it when bringing a delayed course.", say: "oh-mah-tah-seh shee-mah-shee-tah" },
  { title: "Dozo", what: "Please, go ahead. Use it as you set a piece down.", say: "doh-zoh" },
  { title: "Arigato gozaimashita", what: "Thank you very much. Say it as guests leave.", say: "ah-ree-gah-toh goh-zah-ee-mah-shee-tah" },
  { title: "Osusume desu", what: "This is my recommendation.", say: "oh-soo-soo-meh deh-soo" },
];

export const COACH_SECTIONS = [
  { title: "Diner steps", cards: DINER_STEPS },
  { title: "Omakase steps", cards: OMAKASE_STEPS },
  { title: "Etiquette", cards: ETIQUETTE },
  { title: "Glossary", cards: GLOSSARY },
  { title: "Phrases", cards: PHRASES },
] as const;


const WAITER_SECTIONS = [
  { title: "Service steps", cards: DINER_STEPS },
  { title: "Teamwork", cards: [
    { title: "Ask the kitchen", what: "Name the table, seat and exact question. Wait for a specific answer.", say: "Can you check the garnish and shared prep for table 4, seat 2?", why: "Seen acknowledges a request; it does not resolve it." },
    { title: "Read back the order", what: "Check the guest, dish and dietary requests before sending the draft.", say: "Salmon for seat one. Have I got that right?", why: "A draft is not a kitchen ticket." },
    { title: "Ask the floor lead", what: "Tell the lead which table needs help and what remains to be done.", say: "Mei, can you check on table five while I run food?", why: "A clear owner makes a handoff useful." },
    { title: "Hand over open work", what: "Include guest notes and unanswered questions, even if marked Seen.", why: "The next colleague should not mistake acknowledgement for completion." },
  ] },
  { title: "Etiquette", cards: [ETIQUETTE[0]!, ETIQUETTE[3]!,
    { title: "Unknown is not no", what: "Ask about preferences and dietary needs when nothing is recorded.", say: "Is there anything you would like us to know?", why: "A blank record is not confirmation." },
    { title: "Confirm a preference", what: "Ask returning guests whether an earlier preference still applies.", say: "Would you still like your coffee black?", why: "People and requests can change." },
  ] },
  { title: "Glossary", cards: [
    { title: "The pass", what: "The kitchen collection point. Check each plate and seat before taking it." },
    { title: "86 / Out", what: "An item is unavailable. Tell the guest and agree on a new choice." },
    { title: "Draft", what: "An order being reviewed. It has not been sent to the kitchen." },
    { title: "Fire / Send", what: "An explicit instruction to start a reviewed order. Practice only simulates it." },
    { title: "Cross-contact", what: "Ingredients can transfer through shared tools, oil or preparation areas. Ask the kitchen." },
  ] },
  { title: "Useful phrases", cards: [
    { title: "Welcome", what: "Introduce yourself and offer help with the menu.", say: "Hi, I am Aya. I will be looking after you tonight." },
    { title: "Check before promising", what: "Be honest when a dietary answer is not yet known.", say: "Let me check with the kitchen before I confirm that." },
    { title: "Keep a guest informed", what: "Give a short update when the team is still checking.", say: "Ken is checking the garnish and preparation. Thank you for waiting." },
  ] },
] satisfies { title: string; cards: readonly CoachCard[] }[];

export function coachSections(mode: Mode): readonly { title: string; cards: readonly CoachCard[] }[] {
  return mode === "floor" ? WAITER_SECTIONS : COACH_SECTIONS;
}
