import {dailyBarIsComplete,earliestLegalNyseOpen,isNyseSession,nextNyseSession} from "./market-calendar.ts";

/** Candidate-only, no production authority, no storage/network/order interface. */
export const SHANNON_FREEZE=Object.freeze({version:"SHANNON-50-10-FULL-research-v1",target:.5,lower:.4,upper:.6,feeBps:8,cashAnnualRate:0,execution:"t+1-market-open",mode:"RESEARCH_ONLY"} as const);
export const DEFENSIVE_CANDIDATE=Object.freeze({version:"VS13-DEF-ROTATION-research-v1",assets:Object.freeze(["GLD","IEF","TLT","UUP","DBC"] as const),smaDays:100,momentumDays:63,volatilityDays:63,frequency:"first-session-of-ISO-week",selection:"top-risk-adjusted-positive-momentum",execution:"t+1-market-open",mode:"RESEARCH_ONLY"} as const);
export type DefenseAsset=typeof DEFENSIVE_CANDIDATE.assets[number];
type Bar={date:string;close:number};
const positive=(v:number)=>Number.isFinite(v)&&v>0;
const inRange=(x:number)=>Number.isFinite(x)&&x>=0&&x<=1;
export function shannonCloseTarget(riskyValue:number,cash:number,initialized:boolean):number|null{
 if(!Number.isFinite(riskyValue)||!Number.isFinite(cash)||riskyValue<0||cash<0||!positive(riskyValue+cash))throw Error("Invalid portfolio");
 const w=riskyValue/(riskyValue+cash);
 if(!initialized||w<SHANNON_FREEZE.lower-1e-12||w>SHANNON_FREEZE.upper+1e-12)return SHANNON_FREEZE.target;
 return null;
}
/** Trading simulation only: fraction of post-fee NAV exactly matches target.
 * Does not issue a real order. Caller must provide genuine next-session open. */
export function shannonMarkToTarget(shares:number,cash:number,open:number,target:number){
 if(!Number.isFinite(shares)||shares<0||!Number.isFinite(cash)||cash<0||!positive(open)||!inRange(target))throw Error("Invalid shadow input");
 const x=shares*open,v=x+cash;
 if(!positive(v))throw Error("Invalid shadow NAV");
 const f=SHANNON_FREEZE.feeBps/10000;
 const y=target*v>=x?target*(v+f*x)/(1+target*f):target*(v-f*x)/(1-target*f);
 const fee=Math.abs(y-x)*f;
 return {shares:y/open,cash:Math.max(0,v-y-fee),fee,turnover:Math.abs(y-x),nav:v-fee};
}
const week=(d:string)=>{
 const x=new Date(d+"T12:00:00Z");
 if(!Number.isFinite(x.getTime())||x.toISOString().slice(0,10)!==d)throw Error("Invalid date");
 x.setUTCDate(x.getUTCDate()-((x.getUTCDay()+6)%7));return x.toISOString().slice(0,10);
};
/** Candidate specification only: every universe member must have identical 100-session
 * history and exact expected dates supplied by the verified calendar. A data outage is
 * not interpreted as a cash signal. Eligibility failure (not missing data) permits cash. */
export function defenseSelect(
 expectedDates:readonly string[],
 data:Readonly<Record<DefenseAsset,readonly Bar[]>>,
 previous:DefenseAsset|null,
 vs13Target:number,
){
 if(![0,.25,.5,.75,1].includes(vs13Target))throw Error("Invalid frozen VS13 target");
 if(expectedDates.length<101||new Set(expectedDates).size!==expectedDates.length||expectedDates.some((d,i)=>!isNyseSession(d)||(i>0&&nextNyseSession(expectedDates[i-1])!==d)))throw Error("Insufficient or unordered calendar");
 const dates=expectedDates.slice(-101);
 const eligible: {asset:DefenseAsset;score:number}[]=[];
 for(const asset of DEFENSIVE_CANDIDATE.assets){
  const rows=data[asset]?.slice(-101);
  if(!rows||rows.length!==101||rows.some((r,i)=>r.date!==dates[i]||!positive(r.close)))throw Error("Missing/stale defensive market data");
  const c=rows.map(r=>r.close),last=c.at(-1)!;
  const sma=c.slice(-100).reduce((s,x)=>s+x,0)/100,mom=last/c[c.length-64]-1;
  const rr=c.slice(-64).slice(1).map((x,i)=>Math.log(x/c[c.length-64+i]));
  const mean=rr.reduce((s,x)=>s+x,0)/rr.length;
  const risk=Math.sqrt(rr.reduce((s,x)=>s+(x-mean)**2,0)/(rr.length-1)*63);
  if(last>sma&&mom>0)eligible.push({asset,score:risk>0?mom/risk:0});
 }
 const selecting=week(dates.at(-1)!)!==week(dates.at(-2)!);
 const selection=selecting?(eligible.sort((a,b)=>b.score-a.score||a.asset.localeCompare(b.asset))[0]?.asset??null):
  previous!==null&&eligible.some(x=>x.asset===previous)?previous:null;
 return {selection,allocation:vs13Target>0?{TQQQ:vs13Target,CASH:1-vs13Target}:selection?{[selection]:1,CASH:0}:{CASH:1}};
}

export type ShadowBar={date:string;open:number;close:number;sourceSha:string;priceHash:string;observedAt:string};
export type ShadowShannonRow={version:typeof SHANNON_FREEZE.version;date:string;observedAt:string;sourceSha:string;priceHash:string;close:number;shares:number;cash:number;equity:number;fee:number;orders:number;pending:number|null;brokerOrderAllowed:false};
/** Prepare a prospective model observation. No file writes. Duplicate exact source is a no-op;
 * missing session or a changed source for an observed date fails closed until explicit review.
 * Corporate action reconciliation must be verified externally; no split interpolation. */
export function observeShannon(
 prior:readonly ShadowShannonRow[],bar:ShadowBar,activatedAt:string,now:string,previousCloseVerified:number|null,
):readonly ShadowShannonRow[]{
 const old=prior.at(-1),assertTime=(s:string)=>Number.isFinite(Date.parse(s));
 if(!assertTime(now)||!assertTime(activatedAt)||!assertTime(bar.observedAt)||Date.parse(bar.observedAt)<Date.parse(activatedAt)||Date.parse(bar.observedAt)>Date.parse(now)||!isNyseSession(bar.date)||!dailyBarIsComplete(bar.date,bar.observedAt,15)||earliestLegalNyseOpen(bar.date,bar.observedAt)!==nextNyseSession(bar.date)||!positive(bar.open)||!positive(bar.close)||!/^([a-f0-9]{40})$/.test(bar.sourceSha)||!/^([a-f0-9]{64})$/.test(bar.priceHash))throw Error("Invalid or nonprospective observation");
 const duplicate=prior.find(r=>r.date===bar.date);
 if(duplicate){
  if(duplicate.sourceSha===bar.sourceSha&&duplicate.priceHash===bar.priceHash)return prior;
  throw Error("Observed date conflict");
 }
 if(earliestLegalNyseOpen(bar.date,now)!==nextNyseSession(bar.date)||Date.parse(now)-Date.parse(bar.observedAt)>5*60*1000)throw Error("Observation must be captured prospectively before next open");
 if(old&&(bar.date!==nextNyseSession(old.date)||previousCloseVerified!==old.close))throw Error("Gap or corporate-action review required");
 // First observation is all cash. It generates an initial target but executes only next session.
 let shares=old?.shares??0,cash=old?.cash??100,fee=0,orders=0;
 if(old&&old.pending!==null){
  const fill=shannonMarkToTarget(shares,cash,bar.open,old.pending);
  shares=fill.shares;cash=fill.cash;fee=fill.fee;orders=fill.turnover>0?1:0;
 }
 const equity=shares*bar.close+cash;
 const pending=shannonCloseTarget(shares*bar.close,cash,!!old);
 const row:ShadowShannonRow={version:SHANNON_FREEZE.version,date:bar.date,observedAt:bar.observedAt,sourceSha:bar.sourceSha,priceHash:bar.priceHash,close:bar.close,shares,cash,equity,fee,orders,pending,brokerOrderAllowed:false};
 return [...prior,row];
}
