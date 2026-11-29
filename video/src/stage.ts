// Fixed-clock film of the real waiter app. Graphics outside the lens are explanations,
// not extra screens on G2. No network, real microphone or provider connection is used.
import type { Action, Floor, TeamMessage } from '../../shared/contract';
import { apply, refresh } from '../../shared/engine';
import { handoverText } from '../../shared/handover';
import { DEMO } from '../../shared/demo';
import { waiterFloor } from '../../shared/sample';
import { coachSections } from '../../shared/coach';
import { H, W, hudFor } from '../../apps/glasses/src/hud';
import * as model from '../../apps/glasses/src/model';
import { GREEN, paintHud } from '../../apps/glasses/src/paint';
import { scenes, type Beat, type Room } from './scenes';

const EPOCH = Date.UTC(2026, 10, 29, 10, 0);
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id)! as T;
const stage = get('stage');
const lens = document.querySelector<HTMLCanvasElement>('canvas')!;
const ctx = lens.getContext('2d')!;
lens.width = W * 2; lens.height = H * 2; ctx.scale(2, 2);
const fit = () => stage.style.setProperty('--stage-scale', String(Math.min(innerWidth / 1920, innerHeight / 1080)));
fit(); addEventListener('resize', fit);
let state: model.State;
let room: Room = 'diner';
let scene = scenes[0]!;
let activeIndex = -1, stepIndex = 0, lastAt = -1, clockOffset = 0, now = EPOCH;
let previous = '';
let gesture: { text: string; until: number } | undefined;
let spoken: { text: string; until: number } | undefined;
const rooms = new Map<Room, model.State>();
const trace: Record<string, string[]> = {};
const voiceRoutes: Record<string, string> = {};
const keyMoments = new Set<string>();

function go(next: Room) {
  if (state) rooms.set(room, state);
  room = next;
  const prior = rooms.get(room);
  if (prior) state = model.floorChanged(prior, refresh(prior.floor, now));
  else {
    const floor = refresh(waiterFloor(now, next === 'walk-in' ? 'walk-in' : next === 'regular' ? 'regular' : 'first-shift'), now);
    state = { floor, ui: model.initialUi('floor', 'sample', true, false, true) };
  }
}
function receive(action: Action) {
  const result = apply(state.floor, action, now);
  state = model.floorChanged(state, result.floor);
  if (action.type === 'order') {
    if (result.effects.some(effect => effect.kind === 'ticket' || effect.kind === 'fire')) throw new Error('Draft leaked a kitchen ticket');
    if (!result.floor.tables.find(t => t.id === '4')?.orders.some(o => o.dish === 'salmon' && o.status === 'draft')) throw new Error('Expected draft order');
    keyMoments.add('order draft: no kitchen effect');
  }
  if (action.type === 'fire') {
    if (!result.effects.some(effect => effect.kind === 'fire')) throw new Error('Explicit send produced no kitchen request');
    keyMoments.add('order explicitly sent');
  }
}
function run(step: model.Step) {
  state = step.state;
  for (const command of step.commands) {
    if (command.kind === 'mode') go('diner');
    if (command.kind === 'practice-undo') state = { ...state, floor: command.floor };
    if (command.kind === 'handover') receive({ type: 'message', channel: 'manager', text: handoverText(state.floor) });
  }
}
function tap() { run(model.handle(state, { kind: 'tap' }, now)); }
function home() {
  for (let i = 0; state.ui.screen !== 'now' && i < 20; i++) run(model.handle(state, { kind: 'double' }, now));
  if (state.ui.screen !== 'now') throw new Error('Cannot return to service list');
}
function point(match: (entry: model.Entry) => boolean) {
  const to = model.entries(state).findIndex(match);
  if (to < 0) throw new Error(`Missing navigation target in ${scene.id}/${state.ui.screen}`);
  const delta = to - state.ui.cursor;
  for (let i = 0; i < Math.abs(delta); i++) run(model.handle(state, { kind: delta > 0 ? 'down' : 'up' }, now));
}
function enterTable(id: string) {
  home(); point(entry => entry.open?.screen === 'table' && entry.open.table === id); tap();
}
function select(target: Extract<Beat, {kind: 'select'}>['target']) {
  if (target.screen === 'guest') {
    enterTable(target.table ?? '4');
    point(entry => entry.open?.screen === 'guests'); tap();
  } else if (target.screen === 'table' || target.screen === 'coach' || target.screen === 'notes' || target.screen === 'messages' || target.screen === 'menu') home();
  point(entry => entry.open?.screen === target.screen && (!target.table || entry.open.table === target.table)
    && (!target.seat || entry.open.seat === target.seat) && (!target.title || entry.label.includes(target.title)));
}
function voice(beat: Extract<Beat, {kind: 'voice'}>) {
  spoken = { text: beat.text, until: now + 4500 };
  const before = state;
  run(model.ambient(state, beat.text, now));
  const action = state.ui.pending?.action, expected = beat.expected;
  if (!action || action.type !== expected.type || action.text.toLowerCase() !== expected.text.toLowerCase()
    || action.table !== expected.table || action.seat !== expected.seat
    || (action.type === 'message' && (expected.type !== 'message' || action.channel !== expected.channel))) throw new Error(`Wrong voice destination: ${beat.text}`);
  const ignored = model.ambient(before, 'the weather is nice tonight', now);
  const cancelled = model.ambient(state, 'cancel', now + model.CONFIRM_MS - 1);
  const after = model.tickUi(cancelled.state, now + model.CONFIRM_MS + 1);
  if (ignored.state !== before || cancelled.state.ui.pending || after.state.floor !== before.floor || after.commands.length) throw new Error('Ignored or cancelled speech mutated the service');
  voiceRoutes[scene.id] = 'Correct table/seat; unrelated speech and cancelled preview leave the floor unchanged';
}
function input(beat: Beat) {
  switch (beat.kind) {
    case 'go': go(beat.room); break;
    case 'clock': clockOffset += beat.ms; now += beat.ms; break;
    case 'select': select(beat.target); break;
    case 'voice': voice(beat); break;
    case 'floor':
      receive(beat.action);
      if (beat.action.type === 'order' || beat.action.type === 'fire') enterTable('4');
      break;
    case 'ring':
      gesture = { text: beat.input.kind === 'tap' ? 'Tap to open' : beat.input.kind === 'double' ? 'Back' : `Scroll ${beat.input.kind}`, until: now + 1500 };
      run(model.handle(state, beat.input, now)); break;
    case 'status': {
      const item = state.floor.messages.find(message => message.dir === 'out' && message.channel === beat.channel);
      if (!item) throw new Error(`No message for ${beat.channel}`);
      receive({ type: 'message-status', id: item.id, status: beat.status });
      keyMoments.add(`${beat.channel}: ${beat.status}`); break;
    }
    case 'handover':
      home(); point(entry => entry.open?.screen === 'notes'); tap();
      point(entry => entry.command?.kind === 'handover'); tap();
      break;
    case 'card': {
      const cards = coachSections(state.floor.mode)[state.ui.section ?? 0]?.cards ?? [];
      const index = cards.findIndex(card => card.title === beat.title);
      if (index < 0) throw new Error('Missing Coach card');
      for (let i = state.ui.index ?? 0; i < index; i++) run(model.handle(state, { kind: 'down' }, now));
      break;
    }
  }
}
function el<K extends keyof HTMLElementTagNameMap>(tag: K, text = '', cls = '') {
  const node = document.createElement(tag); node.textContent = text; if (cls) node.className = cls; return node;
}
function context(label: string, ...copy: string[]) {
  const section = el('section', '', 'context-item');
  section.append(el('p', label, 'eyebrow'), ...copy.map(line => el('p', line, 'copy'))); return section;
}
const receipts = { pending: 'Pending', sent: 'Sent · simulated', seen: 'Seen · acknowledged, not completed', failed: 'Not sent' };
function bubble(message: TeamMessage) {
  const node = el('div', '', `bubble ${message.dir}`);
  node.append(el('p', message.dir === 'in' ? message.from ?? 'Team' : 'Aya → team', 'status'), el('p', message.text, message.text.includes('\n') ? 'copy handover' : 'copy'));
  if (message.dir === 'out') node.append(el('p', receipts[message.status ?? 'pending'], 'receipt'));
  return node;
}
function orientation() {
  const node = get('orientation'); node.replaceChildren();
  node.append(el('p', 'Scene-setting graphic · not a glasses screen', 'eyebrow'), el('h2', `${DEMO.venue} · ${DEMO.location}`), el('p', 'Aya’s first Friday shift. Mei is the floor lead; Ken is in the kitchen.', 'orientation-copy'));
  const map = el('div', '', 'room-plan');
  for (const table of state.floor.tables) {
    const tile = el('div', '', `room-table ${table.id === (room === 'walk-in' ? '3' : room === 'regular' ? '2' : '4') ? 'selected' : ''}`);
    tile.append(el('strong', `Table ${table.label}`), el('span', table.party ?? (table.seats.length ? 'Guests · details not recorded' : 'Available')));
    if (table.id === '4') tile.append(el('small', 'Dana · seat 2'));
    map.append(tile);
  }
  node.append(map);
  if (scene.panel === 'sources') node.append(el('p', 'Booking → host confirms seat → waiter asks guest → team checks the request', 'orientation-copy'));
}
function board() {
  const aside = get('board'), floor = state.floor;
  aside.replaceChildren(el('p', 'Off-glasses explainer · team simulation', 'board-label'));
  const intro = (label: string, title: string) => aside.append(el('p', label, 'eyebrow'), el('h2', title));
  const table = floor.tables.find(item => item.id === (room === 'walk-in' ? '3' : room === 'regular' ? '2' : '4'))!;
  switch (scene.panel) {
    case 'orientation':
      intro('The wearer', 'Meet Aya'); aside.append(context('Her job', 'New dining-room waiter', 'Learn the menu. Ask the team.'), context('Her support', 'Mei mentors Aya. Ken answers kitchen questions.')); break;
    case 'sources':
      intro('Where it comes from', 'Prepared, not guessed');
      for (const source of DEMO.sources.slice(0, 3)) aside.append(context(`${source.name} · sample`, source.label));
      break;
    case 'service':
      intro('Booked party · sample', 'Table 4 / seat 2');
      aside.append(context('TableCheck snapshot', 'Dana reported a shellfish restriction.'), context('Host record', 'Dana is seated at seat 2.'), context('Not recorded', 'Dressing preference and previous visits.'));
      keyMoments.add('source and unknown explained'); break;
    case 'coach': {
      intro('Notion venue guide · sample', 'Support a new waiter');
      const card = state.ui.screen === 'coach-card' ? coachSections(state.floor.mode)[state.ui.section ?? 0]?.cards[state.ui.index ?? 0] : undefined;
      aside.append(context(card?.title ?? 'Steps of service', card?.what ?? 'Greet, confirm dietary needs, explain the menu and check with the team.'));
      if (state.ui.screen === 'coach-card') keyMoments.add('waiter coach card');
      break;
    }
    case 'note': {
      intro('Learned from Dana', 'Dressing on the side');
      const note = floor.notes.find(item => item.table === '4' && item.seat === 2 && /dressing on the side/i.test(item.text));
      aside.append(context(note ? 'Saved to Table 4 / seat 2' : 'Preview before saving', note?.text ?? 'Only an explicit note is saved; Cancel stops it.'), el('p', 'Captured by Aya this shift. Not inferred from the booking.', 'legend'));
      if (note) keyMoments.add('note saved to Dana seat 2'); break;
    }
    case 'order': {
      intro('Table 4 / seat 1', 'Salmon order');
      for (const line of table.orders) aside.append(context(line.status === 'draft' ? 'Draft · not sent' : 'Kitchen request · simulated', `${line.seat ? `Seat ${line.seat} · ` : ''}${floor.menu.find(dish => dish.id === line.dish)?.name ?? line.dish}`));
      if (!table.orders.length) aside.append(context('Before adding', 'No ticket has been sent.'));
      aside.append(el('p', 'Dana’s dietary question remains separate and open. No POS integration is claimed.', 'legend')); break;
    }
    case 'variation':
      intro('Walk-in · Table 3', 'Ask before assuming'); aside.append(context('No booking or history', 'Name, preferences and dietary needs are not recorded.'), context('The next step', 'Ask the guest, then save only what they share.'));
      if (table.seats.every(seat => !seat.visits && !seat.favorite && !seat.prefs?.length)) keyMoments.add('walk-in stays unknown'); break;
    case 'chat': {
      const channel = scene.channel ?? 'kitchen';
      intro('Telegram room · simulated', channel === 'manager' ? 'Mei / next shift' : 'Ken / kitchen');
      const messages = floor.messages.filter(item => item.channel === channel);
      const out = messages.find(item => item.dir === 'out'), reply = messages.find(item => item.dir === 'in' && (!out || item.at >= out.at));
      const chat = el('div', '', 'chat');
      if (out) chat.append(bubble(out));
      if (reply) chat.append(bubble(reply));
      aside.append(out || reply ? chat : context('Before sending', 'A dietary question is not an approved order.'));
      if (reply) keyMoments.add('kitchen reply still checking');
      if (channel === 'manager' && out) {
        if (!/dressing on the side/i.test(out.text) || !/dairy in tomato soup/i.test(out.text)) throw new Error('Handover lost the guest note or open dietary request');
        keyMoments.add('handover keeps note and open request');
      }
      break;
    }
  }
}
function renderCard() {
  get('card').classList.toggle('end', true);
  get('card-kicker').textContent = 'Omotenashi / fictional Harbor Table';
  get('card-title').textContent = scene.title;
  get('card-sub').textContent = '';
  get('card-link').replaceChildren(el('span', 'Try the waiter practice', 'install'), el('span', 'omotenashi.qolso.com'));
}
function frame(index: number, at: number, start: number) {
  if (index !== activeIndex) {
    if (index !== activeIndex + 1 || !scenes[index]) throw new Error('Scenes must render in order');
    activeIndex = index; scene = scenes[index]!; stepIndex = 0; lastAt = -1; gesture = spoken = undefined;
    get('chapter').textContent = scene.chapter; get('title').textContent = scene.title; get('caption').textContent = scene.caption;
    get('count').textContent = `${String(index + 1).padStart(2, '0')} / ${scenes.length}`;
    get('edit-progress').replaceChildren(...scenes.map((_, i) => el('span', '', i === index ? 'current' : '')));
    get('feature').hidden = Boolean(scene.card); get('card').hidden = !scene.card;
    if (scene.card) renderCard();
  }
  if (scene.card) return at === 0;
  if (at < lastAt) throw new Error('Clock cannot run backwards'); lastAt = at;
  now = EPOCH + start + at + clockOffset;
  for (const beats = scene.beats ?? []; stepIndex < beats.length && beats[stepIndex]!.at <= at; stepIndex++) input(beats[stepIndex]!);
  if (!state) go('diner');
  state = model.floorChanged(state, refresh(state.floor, now)); run(model.tickUi(state, now));
  const screens = trace[scene.id] ??= []; if (!screens.includes(state.ui.screen)) screens.push(state.ui.screen);
  const isOrientation = scene.panel === 'orientation' || scene.panel === 'sources';
  get('orientation').hidden = !isOrientation; get('glasses-display').hidden = isOrientation;
  if (isOrientation) orientation();
  const activeGesture = gesture && now < gesture.until ? gesture.text : '';
  const activeSpeech = spoken && now < spoken.until ? `Scripted speech · ${spoken.text}` : '';
  for (const [id, text] of [['gesture', activeGesture], ['heard', activeSpeech]] as const) { get(id).hidden = !text; get(id).textContent = text; }
  board();
  const hud = hudFor(state, now);
  const key = JSON.stringify([index, hud, activeGesture, activeSpeech, get('board').textContent]);
  if (key === previous) return false; previous = key; paintHud(ctx, hud, GREEN); return true;
}
Object.assign(window, { film: { frame, evidence: () => ({ trace, voiceRoutes, keyMoments: [...keyMoments], usesHotelFallback: false }) } });
