// Deterministic snapshots of the real waiter app. No simulated camera footage.
import { apply, refresh } from '../../../shared/engine';
import { waiterFloor } from '../../../shared/sample';
import { hudFor } from './hud';
import { ambient, entries, handle, initialUi, tickUi, type State } from './model';
import { paintHud } from './paint';
const T=Date.UTC(2026,10,29,10);
const base=(floor=waiterFloor(T)):State=>({floor:refresh(floor,T),ui:initialUi('floor','sample',true,false,true)});
const point=(state:State,pattern:RegExp):State=>{
 const cursor=entries(state).findIndex(row=>pattern.test(row.label));
 if(cursor<0) throw new Error(`Missing ${pattern} on ${state.ui.screen}`);
 return {...state,ui:{...state.ui,cursor}};
};
const open=(state:State,pattern:RegExp)=>handle(point(state,pattern),{kind:'tap'},T).state;
const start=base();
const table=open(start,/^Table 4$/);
const guest=open(open(table,/^Guests$/),/^S2 /);
const preview=ambient(guest,'note table 4 seat 2 prefers dressing on the side',T).state;
const saved=tickUi(preview,T+3_000).state;
let chat=apply(saved.floor,{type:'message',channel:'kitchen',table:'4',seat:2,text:'Table 4 seat 2 asks about dairy in tomato soup'},T).floor;
chat=apply(chat,{type:'message-status',id:chat.messages[0]!.id,status:'seen'},T+1).floor;
chat=apply(chat,{type:'inbox',channel:'kitchen',table:'4',seat:2,from:'Ken',text:'Checking ingredients and shared prep. Please wait for confirmation.'},T+2).floor;
const draft=apply(saved.floor,{type:'order',table:'4',seat:1,dish:'salmon'},T).floor;
const coach=open(start,/^Coach$/);
const coachRow=entries(coach).findIndex(row=>row.open?.screen==='coach-card');
const coachCard=handle({...coach,ui:{...coach.ui,cursor:coachRow}},{kind:'tap'},T).state;
const unknown=open(open(open(base(waiterFloor(T,'walk-in')),/^Table 3$/),/^Guests$/),/^S1/);
const shots:[string,State][]=[
 ['waiter-now',point(start,/^Table 4$/)],['waiter-table',table],['waiter-guest',saved],
 ['waiter-note-confirm',preview],['waiter-messages',open(base(chat),/^Messages/)],
 ['waiter-order-draft',point(open(base(draft),/^Table 4$/),/^Send reviewed/)],
 ['waiter-coach',coachCard],['waiter-unknown',unknown],
];
// Guest facts are opened through its actions, rather than inserting a fake screen.
shots.push(['waiter-facts',open(handle(saved,{kind:'tap'},T).state,/^Where this info/)]);
const root=document.querySelector('#shots')!;
for(const [name,state] of shots){
 const figure=document.createElement('figure'),canvas=document.createElement('canvas');
 canvas.width=576;canvas.height=288;canvas.id=name;
 const caption=document.createElement('figcaption');caption.textContent=name;
 paintHud(canvas.getContext('2d')!,hudFor(state,T));figure.append(canvas,caption);root.append(figure);
}
document.body.dataset.ready='1';
