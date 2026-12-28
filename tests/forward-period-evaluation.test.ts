import test from "node:test";
import assert from "node:assert/strict";
import {type Point,type Series,commonMetrics,splitCommon,individualMetrics,goldSegmentSummaries,evaluationSeries} from "../lib/forward-period-evaluation.ts";
const pt=(date:string,value:number,timely=true,breakBefore=false):Point=>({date,value,timely,breakBefore,orders:1,allocation:[.5,0,.5]});
const series=(id:string,points:Point[]):Series=>({id,label:id,start:"2026-12-14",latest:points.at(-1)?.date??null,expected:9,observations:points.length,timely:points.filter(p=>p.timely).length,points,error:null});
test("intersection splits at missing days, late observations and Gold resets",()=>{
 const a=series("A",[pt("2026-12-14",100),pt("2026-12-15",110),pt("2026-12-16",90),pt("2026-12-17",95),pt("2026-12-18",100),pt("2026-12-21",110)]);
 const b=series("B",[pt("2026-12-14",50),pt("2026-12-15",55),pt("2026-12-16",100,true,true),pt("2026-12-17",120,false),pt("2026-12-18",90),pt("2026-12-21",99)]);
 const runs=splitCommon([a,b]);assert.deepEqual(runs.map(r=>r.dates),[["2026-12-14","2026-12-15"],["2026-12-16"],["2026-12-18","2026-12-21"]]);
 assert.ok(Math.abs(commonMetrics(b,runs[2])!.return-.1)<1e-12);assert.equal(commonMetrics(b,runs[2])!.vol,null);
 assert.equal(commonMetrics(b,{from:"2026-12-15",to:"2026-12-16",dates:["2026-12-15","2026-12-16"]}),null);
});
test("group independence and invalid duplicate fail closed",()=>{
 const a=series("A",[pt("2026-12-14",100),pt("2026-12-15",90),pt("2026-12-16",120)]);
 const b=series("B",[pt("2026-12-15",100),pt("2026-12-16",101)]);
 assert.equal(splitCommon([a])[0].dates.length,3);assert.equal(splitCommon([a,b])[0].dates.length,2);
 assert.deepEqual(splitCommon([series("C",[b.points[0],b.points[0]])]),[]);
 assert.equal(commonMetrics(a,splitCommon([a])[0])!.dd,-.09999999999999998);
 assert.equal(individualMetrics(a,b).vol,null);
});
test("normalization is not affected by initial index, first-day operations excluded",()=>{
 const s=series("A",[pt("2026-12-14",40),pt("2026-12-15",32),pt("2026-12-16",44)]);
 const m=commonMetrics(s,splitCommon([s])[0])!;
 assert.ok(Math.abs(m.finalIndex-110)<1e-12);assert.ok(Math.abs(m.dd+.2)<1e-12);assert.equal(m.orders,2);assert.equal(m.vol,null);
});
test("Gold reset index never implies a cumulative return across gaps",()=>{
 const rows=[{marketDataDate:"2026-12-14",continuity:{kind:"INITIAL"},index:80,maxDd:-.2,orderLegs:1},{marketDataDate:"2026-12-16",continuity:{kind:"GAP_RESET"},index:102,maxDd:0,orderLegs:1},{marketDataDate:"2026-12-17",continuity:{kind:"CONTIGUOUS"},index:99,maxDd:-.03,orderLegs:0}];
 const v=goldSegmentSummaries({ok:true,rows} as unknown as Parameters<typeof goldSegmentSummaries>[0]);
 assert.equal(v.length,2);assert.ok(Math.abs(v[0].modelReturn+.2)<1e-12);assert.ok(Math.abs(v[1].modelReturn+.01)<1e-12);
});

test("native adapter counts LIVE separately from timely, excludes backfill and validates equity",()=>{
 const rows=[
  {strategyVersion:"V",marketDataDate:"2026-12-21",recordedAt:"2026-12-22T10:00:00Z",recordMode:"LIVE",dataStatus:"VALID",equity:100,targetExposure:.5,execution:null},
  {strategyVersion:"V",marketDataDate:"2026-12-22",recordedAt:"2026-12-23T16:00:00Z",recordMode:"LIVE",dataStatus:"VALID",equity:101,targetExposure:.5,execution:null},
  {strategyVersion:"V",marketDataDate:"2026-12-23",recordedAt:"2026-12-25T11:00:00Z",recordMode:"BACKFILLED_OBSERVATION",dataStatus:"BACKFILLED_NO_SIGNAL",equity:103,targetExposure:.5,execution:null},
  {strategyVersion:"V",marketDataDate:"2026-12-24",recordedAt:"2026-12-24T19:00:00Z",recordMode:"LIVE",dataStatus:"VALID",equity:104,targetExposure:0,execution:null},
 ];
 const ledger={freezes:[{version:"V",name:"test",startDate:"2026-12-21"}],records:rows};
 const g={ok:false,rows:[]},v={ok:false,rows:[]};
 const a=evaluationSeries(ledger as unknown as Parameters<typeof evaluationSeries>[0],null,g as unknown as Parameters<typeof evaluationSeries>[2],v as unknown as Parameters<typeof evaluationSeries>[3]);
 assert.equal(a[0].observations,3);assert.equal(a[0].expected,4);assert.equal(a[0].timely,2);assert.deepEqual(a[0].points.map(x=>x.timely),[true,false,true]);
 assert.equal(splitCommon([a[0]]).length,2);assert.equal(a[1].points.length,0);
});
