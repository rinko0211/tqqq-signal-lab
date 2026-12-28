import {countNyseSessions,dailyBarIsComplete,earliestLegalNyseOpen,isNyseSession,nextNyseSession} from "./market-calendar.ts";
import type {ForwardLedger} from "./forward.ts";
import type {Phase5Ledger} from "./phase5-forward.ts";
import type {GoldEvidence} from "./gold-forward-evidence.ts";
import type {GoldModelEvidence} from "./gold-performance-evidence.ts";

export const GOLD_ID="TQQQ-Gold50-Research-v0.1";
export const BENCHMARK_ID="QQQ-BH-v1.0";
export const MIN_VOL_RETURNS=20;
export type Point={date:string;value:number;timely:boolean;breakBefore:boolean;orders:number;allocation:number[]};
export type Series={id:string;label:string;start:string;latest:string|null;expected:number;observations:number;timely:number;points:Point[];error:string|null};
export type Interval={from:string;to:string;dates:string[]};
const valid=(n:number)=>Number.isFinite(n)&&n>0;
const unit=(n:number)=>Number.isFinite(n)&&n>=0&&n<=1;
function timely(date:string,time:string){
 try{return dailyBarIsComplete(date,time,0)&&earliestLegalNyseOpen(date,time)===nextNyseSession(date)}catch{return false}
}
function sortedUnique<T extends {marketDataDate:string}>(rows:T[]){
 let prev="";
 for(const r of rows){if(!isNyseSession(r.marketDataDate)||r.marketDataDate<=prev)throw Error("invalid duplicate or chronological date");prev=r.marketDataDate;}
 return rows;
}
function native(ledger:ForwardLedger|Phase5Ledger|null):Series[]{
 if(!ledger)return[];
 return ledger.freezes.map(f=>{
  const rows=ledger.records.filter(r=>r.strategyVersion===f.version);
  const latest=[...rows.map(r=>r.marketDataDate),...(ledger.coverageGaps??[]).filter(g=>g.strategyVersion===f.version).map(g=>g.marketDataDate)].sort().at(-1)??null;
  const base={id:f.version,label:f.name,start:f.startDate,latest,expected:latest?countNyseSessions(f.startDate,latest):0};
  try{
   sortedUnique(rows);
   if(rows.some(r=>!valid(r.equity)||r.marketDataDate<f.startDate||!unit(r.targetExposure)))throw Error("invalid equity or exposure");
   const live=rows.filter(r=>r.recordMode==="LIVE"&&r.dataStatus==="VALID");
   const points=live.map(r=>({date:r.marketDataDate,value:r.equity,timely:timely(r.marketDataDate,r.recordedAt),
    breakBefore:false,orders:r.execution&&r.execution.turnover>0?1:0,allocation:[r.targetExposure,0,1-r.targetExposure]}));
   return {...base,observations:live.length,timely:points.filter(p=>p.timely).length,points,error:null};
  }catch{return {...base,observations:0,timely:0,points:[],error:"台帳日付・評価値不正"};}
 });
}
export function evaluationSeries(tqqq:ForwardLedger|null,phase5:Phase5Ledger|null,gold:GoldEvidence,risk:GoldModelEvidence):Series[]{
 const out=[...native(tqqq),...native(phase5)];
 const latest=gold.ok?gold.status?.lastRecordedSession??null:null;
 const base={id:GOLD_ID,label:"Gold50",start:"2026-10-12",latest,expected:latest?countNyseSessions("2026-10-12",latest):0};
 const signals=new Map(gold.rows.map(r=>[r.marketDataDate,r]));
 const ontime=gold.ok?gold.rows.filter(r=>timely(r.marketDataDate,r.observedAt)).length:0;
 let points:Point[]=[];
 let error:string|null=null;
 if(gold.ok&&risk.ok){
  try{
   sortedUnique(risk.rows);
   points=risk.rows.map(r=>{
    const prior=signals.get(r.signalDate),current=signals.get(r.marketDataDate);
    if(!prior||!current||!valid(r.index)||!Object.values(r.appliedTarget).every(unit))throw Error("risk row");
    // A priced day needs its previous signal to have been available before this day's open.
    // The same day's signal must also have been genuine and timely for a strict common interval.
    return {date:r.marketDataDate,value:r.index,timely:timely(prior.marketDataDate,prior.observedAt)&&timely(current.marketDataDate,current.observedAt),
     breakBefore:r.continuity.kind!=="CONTIGUOUS",orders:r.orderLegs,allocation:[r.appliedTarget.TQQQ,r.appliedTarget.GLD,r.appliedTarget.CASH]};
   });
  }catch{points=[];error="Gold50価格記録の不整合";}
 }else error=risk.reason??gold.reason??"Gold50価格待ち";
 out.push({...base,observations:gold.ok?gold.rows.length:0,timely:ontime,points,error});
 return out;
}
export function splitCommon(series:Series[]):Interval[]{
 if(!series.length||new Set(series.map(s=>s.id)).size!==series.length||series.some(s=>s.error||!s.points.length))return[];
 if(series.some(s=>new Set(s.points.map(p=>p.date)).size!==s.points.length||s.points.some(p=>!isNyseSession(p.date)||!valid(p.value))))return[];
 const maps=series.map(s=>new Map(s.points.filter(p=>p.timely).map(p=>[p.date,p])));
 const dates=[...maps[0].keys()].filter(d=>maps.every(m=>m.has(d))).sort();
 const runs:Interval[]=[];
 for(const d of dates){
  const last=runs.at(-1);
  if(!last||nextNyseSession(last.to)!==d||maps.some(m=>m.get(d)!.breakBefore))runs.push({from:d,to:d,dates:[d]});
  else{last.to=d;last.dates.push(d);}
 }
 return runs;
}
export function commonMetrics(series:Series, interval:Interval){
 if(interval.dates.length<2||interval.from!==interval.dates[0]||interval.to!==interval.dates.at(-1))return null;
 const map=new Map(series.points.map(p=>[p.date,p]));
 const pts=interval.dates.map(d=>map.get(d));
 if(pts.some(p=>!p||!p.timely||!valid(p.value))||pts.slice(1).some((p,i)=>p!.breakBefore||nextNyseSession(pts[i]!.date)!==p!.date))return null;
 const p=pts as Point[];
 let peak=p[0].value,dd=0;const ret:number[]=[];
 let orders=0;
 for(let i=1;i<p.length;i++){peak=Math.max(peak,p[i].value);dd=Math.min(dd,p[i].value/peak-1);ret.push(p[i].value/p[i-1].value-1);orders+=p[i].orders;}
 const mean=ret.reduce((s,x)=>s+x,0)/ret.length;
 const vol=ret.length>=MIN_VOL_RETURNS?Math.sqrt(ret.reduce((s,x)=>s+(x-mean)**2,0)/(ret.length-1)*252):null;
 const allocation=[0,1,2].map(k=>p.reduce((s,x)=>s+x.allocation[k],0)/p.length);
 return {return:p.at(-1)!.value/p[0].value-1,dd,vol,orders,allocation,points:p.length,initialIndex:100,finalIndex:100*p.at(-1)!.value/p[0].value};
}
/** Every period is normalized separately; no multiplication across gaps or resets. */
export function individualMetrics(s:Series,benchmark:Series|undefined){
 const runs=splitCommon([s]);const latest=runs.at(-1);
 const latestMetrics=latest?commonMetrics(s,latest):null;
 const adjacentReturns=runs.flatMap(run=>{
  const map=new Map(s.points.map(p=>[p.date,p.value]));
  return run.dates.slice(1).map((d,i)=>map.get(d)!/map.get(run.dates[i])!-1);
 });
 const avg=adjacentReturns.length?adjacentReturns.reduce((a,b)=>a+b,0)/adjacentReturns.length:0;
 const vol=adjacentReturns.length>=MIN_VOL_RETURNS?Math.sqrt(adjacentReturns.reduce((a,b)=>a+(b-avg)**2,0)/(adjacentReturns.length-1)*252):null;
 const paired=benchmark?splitCommon([s,benchmark].filter((x,i,a)=>a.findIndex(y=>y.id===x.id)===i)):[];const pair=paired.at(-1);
 const a=pair?commonMetrics(s,pair):null,b=pair&&benchmark?commonMetrics(benchmark,pair):null;
 return {runs:runs.length,latest,latestMetrics,vol,returnSamples:adjacentReturns.length,benchmarkInterval:pair&&a&&b?pair:null,excess:a&&b?a.return-b.return:null};
}
export function goldSegmentSummaries(risk:GoldModelEvidence){
 if(!risk.ok)return[];
 const result:{from:string;to:string;count:number;modelReturn:number;maxDd:number;orders:number}[]=[];
 for(const r of risk.rows){
  const v=result.at(-1);
  if(!v||r.continuity.kind!=="CONTIGUOUS"){
   result.push({from:r.marketDataDate,to:r.marketDataDate,count:1,modelReturn:r.index/100-1,maxDd:r.maxDd,orders:r.orderLegs});
  }else{v.to=r.marketDataDate;v.count++;v.modelReturn=r.index/100-1;v.maxDd=r.maxDd;v.orders+=r.orderLegs;}
 }
 return result;
}
