import test from "node:test";import assert from "node:assert/strict";
import {SHANNON_FREEZE,DEFENSIVE_CANDIDATE,shannonCloseTarget,shannonMarkToTarget,defenseSelect,observeShannon} from "../lib/shadow-candidate-rules.ts";
test("Shannon only acts beyond thresholds; exact endpoints do not trigger",()=>{
 assert.equal(shannonCloseTarget(0,100,false),.5);
 assert.equal(shannonCloseTarget(40,60,true),null);
 assert.equal(shannonCloseTarget(60,40,true),null);
 assert.equal(shannonCloseTarget(39.99,60.01,true),.5);
 assert.equal(shannonCloseTarget(60.01,39.99,true),.5);
 assert.throws(()=>shannonCloseTarget(0,0,true));
});
test("Shannon exact net allocation after costs, purchase and sale",()=>{
 for(const [shares,cash] of [[0,100],[.9,10],[.25,75]]){
  const r=shannonMarkToTarget(shares,cash,100,.5);
  assert.ok(Math.abs(r.shares*100/(r.shares*100+r.cash)-.5)<1e-12);
  assert.ok(Math.abs(r.nav+r.fee-(shares*100+cash))<1e-10);
  assert.ok(Math.abs(r.fee-r.turnover*.0008)<1e-12);
 }
 assert.equal(SHANNON_FREEZE.mode,"RESEARCH_ONLY");
});
import {nextNyseSession} from "../lib/market-calendar.ts";
const dates=["2026-01-12"];while(dates.length<101)dates.push(nextNyseSession(dates.at(-1)!));
const make=(fall=false)=>Object.fromEntries(DEFENSIVE_CANDIDATE.assets.map((s,i)=>[s,dates.map((d,j)=>({date:d,close:100+(fall?-1:1)*j*(.1+i*.08)+Math.sin(j)*.02}))])) as Parameters<typeof defenseSelect>[1];
test("Defensive never changes VS13 nonzero stock allocation; cash if none eligible",()=>{
 for(const w of [.25,.5,.75,1])assert.deepEqual(defenseSelect(dates,make(),null,w).allocation,{TQQQ:w,CASH:1-w});
 assert.deepEqual(defenseSelect(dates,make(true),null,0).allocation,{CASH:1});
});
test("Missing/stale defensive data are rejected, not fabricated cash signal",()=>{
 const input=make();input.GLD=input.GLD.slice(0,-1);
 assert.throws(()=>defenseSelect(dates,input,null,0),/Missing/);
 assert.throws(()=>defenseSelect(dates,make(),null,.33),/Invalid frozen VS13/);
});

const mk=(date:string,observedAt:string,price=100)=>({date,observedAt,open:price,close:price,sourceSha:"a".repeat(40),priceHash:"b".repeat(64)});
test("Prospective start in cash, next session only, idempotent and no retroactive fill",()=>{
 const start="2026-12-21T00:00:00Z",first=mk("2026-12-21","2026-12-21T22:00:00Z"),second=mk("2026-12-22","2026-12-22T22:00:00Z");
 const a=observeShannon([],first,start,first.observedAt,null);
 assert.equal(a[0].equity,100);assert.equal(a[0].shares,0);assert.equal(a[0].pending,.5);
 const b=observeShannon(a,second,start,second.observedAt,100);
 assert.equal(a.length,1);assert.equal(b.length,2);assert.ok(b[1].fee>0);
 assert.equal(b[1].pending,null);assert.equal(observeShannon(b,second,start,second.observedAt,100),b);
 assert.throws(()=>observeShannon(a,mk("2026-12-23","2026-12-23T22:00:00Z"),start,"2026-12-23T22:00:00Z",100),/Gap/);
 assert.throws(()=>observeShannon(a,second,start,second.observedAt,99),/corporate-action/);
 assert.throws(()=>observeShannon(a,{...first,priceHash:"c".repeat(64)},start,first.observedAt,null),/conflict/);
 assert.throws(()=>observeShannon([],first,"2026-12-22T00:00:00Z",second.observedAt,null),/nonprospective/);
 assert.throws(()=>observeShannon([],first,start,second.observedAt,null),/prospectively/);
});
