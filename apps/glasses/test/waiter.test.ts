import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { apply, primaryAction, refresh } from '../../../shared/engine';
import { handoverText } from '../../../shared/handover';
import { routeUtterance } from '../../../shared/intents';
import { waiterFloor, waiterScript } from '../../../shared/sample';
import { ambient, entries, guestRecordText, handle, initialUi, tickUi, type State } from '../src/model';
import { SampleSource } from '../src/source';
const T = Date.UTC(2026,10,29,10);
const fresh = (): State => ({ floor: refresh(waiterFloor(T),T), ui: initialUi('floor','sample',true,false,true) });

test('waiter variations have a coherent venue, real unknowns and no invented guest history', () => {
  for (const variation of ['first-shift','regular','walk-in','busy-service'] as const) {
    let floor = waiterFloor(T,variation);
    assert.equal(floor.venue.name,'Harbor Table'); assert.equal(floor.tables.length,8);
    const dana=floor.tables.find(t=>t.id==='4')!.seats.find(s=>s.n===2)!;
    assert.equal(dana.name,'Dana Rivera'); assert.equal(dana.visits,undefined); assert.equal(dana.favorite,undefined); assert.equal(dana.hand,undefined);
    const walkIn=floor.tables.find(t=>t.id==='3')!.seats[0]!;
    assert.equal(walkIn.name,undefined); assert.equal(walkIn.prefs,undefined);
    assert.match(walkIn.notes.join(' '),/Not recorded/);
    for(const beat of waiterScript(variation)) {
      const result=apply(floor,beat.action,T+beat.at); assert.doesNotMatch(result.said,/No table|Not on the menu/); floor=result.floor;
    }
  }
});

test('voice preference is explicit, tied to the right guest and does not become allergy clearance', () => {
  const state=fresh();
  const preview=ambient(state,'note table 4 seat 2 prefers dressing on the side',T);
  assert.equal(preview.state.floor.notes.length,0);
  assert.equal(preview.state.ui.pending?.action.type,'note');
  const cancelled=ambient(preview.state,'cancel',T+1);
  assert.equal(tickUi(cancelled.state,T+10_000).state.floor.notes.length,0);
  const saved=tickUi(preview.state,T+3_000).state;
  assert.deepEqual(saved.floor.notes[0] && {table:saved.floor.notes[0].table,seat:saved.floor.notes[0].seat,text:saved.floor.notes[0].text},{table:'4',seat:2,text:'Prefers dressing on the side'});
  assert.ok(saved.floor.tables.find(t=>t.id==='4')!.seats[1]!.notes.includes('Prefers dressing on the side'));
  const record=guestRecordText({...saved,ui:{...saved.ui,table:'4',seat:2}});
  assert.match(record,/Booking snapshot/); assert.match(record,/Staff note this shift/); assert.match(record,/not kitchen clearance/);
  assert.equal(saved.floor.tables.find(t=>t.id==='4')!.seats[1]!.restrictions.length,1);
  assert.equal(routeUtterance('the weather is nice',state.floor).kind,'ignore');
  const undone=ambient(saved,'undo',T+3_001).state; assert.equal(undone.floor.notes.length,0);
});

test('unknown seats cannot receive an order or a preference, and a draft cannot leak to the kitchen', () => {
  const floor=fresh().floor;
  for(const action of [{type:'note',table:'4',seat:99,text:'no ice'},{type:'order',table:'4',seat:99,dish:'salmon'}] as const) {
    const result=apply(floor,action,T); assert.equal(result.effects.length,0); assert.match(result.said,/No guest/);
  }
  const draft=apply(floor,{type:'order',table:'4',seat:1,dish:'salmon'},T);
  assert.equal(draft.floor.tables.find(t=>t.id==='4')!.state,'seated','a local draft must not imply the kitchen is preparing food');
  assert.equal(draft.effects.length,0); assert.equal(draft.floor.tables.find(t=>t.id==='4')!.orders[0]!.status,'draft');
  const state={floor:draft.floor,ui:{...initialUi('floor','sample'),screen:'table' as const,table:'4'}};
  const send=entries(state).findIndex(row=>row.action?.type==='fire'); assert.ok(send>=0);
  assert.match(entries(state)[send]!.label,/reviewed/);
  const sent=handle({...state,ui:{...state.ui,cursor:send}},{kind:'tap'},T+1);
  assert.equal(sent.state.floor.tables.find(t=>t.id==='4')!.orders[0]!.status,'firing');
  const blocked=apply(apply(draft.floor,{type:'restrict',table:'4',seat:1,allergen:'fish',severity:'severe'},T).floor,{type:'fire',table:'4'},T);
  assert.equal(blocked.effects.length,0); assert.match(blocked.said,/conflict/);
});

test('Seen is not complete: dietary question remains in handover until staff explicitly resolve it', () => {
  let floor=fresh().floor;
  floor=apply(floor,{type:'message',channel:'kitchen',table:'4',seat:2,text:'Table 4 seat 2 asks about dairy in tomato soup'},T).floor;
  const id=floor.messages[0]!.id;
  floor=apply(floor,{type:'message-status',id,status:'seen'},T+1).floor;
  assert.match(handoverText(floor),/Seen by Kitchen.*follow-up still open/);
  floor=apply(floor,{type:'resolve-message',id},T+2).floor;
  assert.equal(floor.messages.find(item=>item.id===id)!.resolved,true);
  assert.doesNotMatch(handoverText(floor),/follow-up still open/);
});

test('waiter practice returns a relevant simulated reply without claiming dietary clearance', async () => {
  let now=T;
  const source=new SampleSource('floor',()=>now,'first-shift');
  const action={type:'message',channel:'kitchen',table:'4',seat:2,text:'Table 4 seat 2 asks about dairy in tomato soup'} as const;
  await source.act(action,apply(source.floor(),action,now).floor);
  source.tick(now+=7_000);
  assert.match(source.floor().messages[0]!.text,/Checking ingredients/);
  assert.match(source.floor().messages[0]!.text,/wait for confirmation/i);
  const handover=await source.handover(); assert.equal(handover.posted,false); assert.match(handover.text,/dairy in tomato soup/);
  await source.setVariation('walk-in'); assert.equal(source.floor().notes.length,0);
});


test('a new dietary restriction holds food even through a food-ready alert, and unsent drafts are named in handover', () => {
  let floor=fresh().floor;
  floor=apply(floor,{type:'order',table:'4',seat:1,dish:'salmon'},T).floor;
  assert.match(handoverText(floor),/0 waiting on food/);
  assert.match(handoverText(floor),/draft NOT sent: S1 Salmon/);
  floor=apply(floor,{type:'fire',table:'4'},T+1).floor;
  floor=apply(floor,{type:'restrict',table:'4',seat:1,allergen:'fish',severity:'severe'},T+2).floor;
  floor=apply(floor,{type:'up',table:'4'},T+3).floor;
  const allergy=floor.alerts.find(alert=>alert.kind==='allergy')!;
  floor=apply(floor,{type:'ack',alert:allergy.id},T+4).floor;
  const ready=floor.alerts.find(alert=>alert.kind==='food-up')!;
  const result=apply(floor,primaryAction(ready,floor),T+5);
  assert.match(result.said,/hold food/);
  assert.equal(result.floor.tables.find(table=>table.id==='4')!.orders[0]!.status,'up');
  assert.equal(result.effects.length,0);
  assert.match(handoverText(result.floor),/1 waiting on food/);
});


test('staff can remove an unsent mistake through the real order card, but cannot erase a sent order', () => {
  const drafted=apply(fresh().floor,{type:'order',table:'4',seat:1,dish:'salmon'},T).floor;
  const line=drafted.tables.find(table=>table.id==='4')!.orders[0]!;
  const state:State={floor:drafted,ui:{...initialUi('floor','sample'),screen:'table',table:'4'}};
  const orderIndex=entries(state).findIndex(row=>row.open?.screen==='dish');
  const card=handle({...state,ui:{...state.ui,cursor:orderIndex}},{kind:'tap'},T).state;
  const actions=handle(card,{kind:'tap'},T).state;
  const remove=entries(actions).findIndex(row=>row.action?.type==='remove-draft');
  assert.ok(remove>=0,'the mistake is reversible before sending');
  const removed=handle({...actions,ui:{...actions.ui,cursor:remove}},{kind:'tap'},T).state;
  assert.equal(removed.ui.screen,'table');
  assert.equal(removed.floor.tables.find(table=>table.id==='4')!.orders.length,0);
  const sent=apply(drafted,{type:'fire',table:'4'},T).floor;
  const rejected=apply(sent,{type:'remove-draft',table:'4',line:line.id},T);
  assert.match(rejected.said,/Only an unsent/);
  assert.equal(rejected.floor.tables.find(table=>table.id==='4')!.orders.length,1);
});

test('a recorded avoid restriction also blocks a conflicting draft from being sent', () => {
  const drafted=apply(fresh().floor,{type:'order',table:'4',seat:2,dish:'chowder'},T).floor;
  const blocked=apply(drafted,{type:'fire',table:'4'},T);
  assert.match(blocked.said,/recorded dietary restriction/);
  assert.equal(blocked.effects.length,0);
});
