const NY_ZONE="America/New_York";
const OPEN_MINUTES=9*60+30;
const CLOSE_MINUTES=16*60;
// A completed session may remain unavailable at the provider for several
// hours. Bounded retries continue until the following NYSE session opens, so
// a one-session gap remains UPDATE_PENDING for that whole recovery window.
// Trading authority still fails closed; DELAYED begins at the following open
// or immediately when two or more completed sessions are missing.
// Official NYSE 2026–2028 core close calendar (NYSE hours-calendars).
const EARLY_CLOSES=new Set(["2026-11-27","2026-12-24","2027-11-26","2028-07-03","2028-11-24"]);
export function sessionCloseMinutes(date:string){return EARLY_CLOSES.has(date)?13*60:CLOSE_MINUTES}
const DATE_RE=/^\d{4}-\d{2}-\d{2}$/;
// One-off full-market closures are not expressible as recurring holidays.
// Keep them explicit so a real closure is never misclassified as a missing
// provider bar in historical validation.
const SPECIAL_FULL_MARKET_CLOSURES=new Set([
  "2018-12-05", // National Day of Mourning for President George H.W. Bush
  "2025-01-09", // National Day of Mourning for President Jimmy Carter
]);
export function isValidIsoMarketDate(date:string){if(!DATE_RE.test(date))return false;const d=new Date(`${date}T12:00:00Z`);return Number.isFinite(d.getTime())&&d.toISOString().slice(0,10)===date}

const nthWeekday=(year:number,month:number,weekday:number,n:number)=>{const d=new Date(Date.UTC(year,month,1));while(d.getUTCDay()!==weekday)d.setUTCDate(d.getUTCDate()+1);d.setUTCDate(d.getUTCDate()+7*(n-1));return d.toISOString().slice(0,10)};
const lastWeekday=(year:number,month:number,weekday:number)=>{const d=new Date(Date.UTC(year,month+1,0));while(d.getUTCDay()!==weekday)d.setUTCDate(d.getUTCDate()-1);return d.toISOString().slice(0,10)};
const observed=(year:number,month:number,day:number)=>{const d=new Date(Date.UTC(year,month,day)),w=d.getUTCDay();if(w===6)d.setUTCDate(d.getUTCDate()-1);if(w===0)d.setUTCDate(d.getUTCDate()+1);return d.toISOString().slice(0,10)};
const easter=(year:number)=>{const a=year%19,b=Math.floor(year/100),c=year%100,d=Math.floor(b/4),e=b%4,f=Math.floor((b+8)/25),g=Math.floor((b-f+1)/3),h=(19*a+b-d-g+15)%30,i=Math.floor(c/4),k=c%4,l=(32+2*e+2*i-h-k)%7,m=Math.floor((a+11*h+22*l)/451),month=Math.floor((h+l-7*m+114)/31)-1,day=(h+l-7*m+114)%31+1;return new Date(Date.UTC(year,month,day))};

export function isNyseHoliday(date:string){
  if(!isValidIsoMarketDate(date))return false;
  if(SPECIAL_FULL_MARKET_CLOSURES.has(date))return true;
  const y=+date.slice(0,4),goodFriday=easter(y);goodFriday.setUTCDate(goodFriday.getUTCDate()-2);
  const holidays=[observed(y,0,1),nthWeekday(y,0,1,3),nthWeekday(y,1,1,3),goodFriday.toISOString().slice(0,10),lastWeekday(y,4,1),observed(y,6,4),nthWeekday(y,8,1,1),nthWeekday(y,10,4,4),observed(y,11,25)];
  if(y>=2022)holidays.push(observed(y,5,19));
  return new Set(holidays).has(date);
}
export function isNyseSession(date:string){if(!isValidIsoMarketDate(date))return false;const d=new Date(`${date}T12:00:00Z`);return ![0,6].includes(d.getUTCDay())&&!isNyseHoliday(date)}
export function nextNyseSession(date:string,delay=1){const d=new Date(`${date}T12:00:00Z`);for(let n=0;n<delay;n++){do d.setUTCDate(d.getUTCDate()+1);while(!isNyseSession(d.toISOString().slice(0,10)))}return d.toISOString().slice(0,10)}
export function countNyseSessions(startDate:string,endDate:string){
  if(!isValidIsoMarketDate(startDate)||!isValidIsoMarketDate(endDate)||endDate<startDate)return 0;
  let count=0,guard=0;const d=new Date(`${startDate}T12:00:00Z`);
  while(d.toISOString().slice(0,10)<=endDate&&guard++<10000){if(isNyseSession(d.toISOString().slice(0,10)))count++;d.setUTCDate(d.getUTCDate()+1)}
  return count;
}

export function nyClock(isoTimestamp:string){
  const date=new Date(isoTimestamp);if(!Number.isFinite(date.getTime()))throw new Error(`Invalid timestamp: ${isoTimestamp}`);
  const parts=new Intl.DateTimeFormat("en-US",{timeZone:NY_ZONE,year:"numeric",month:"2-digit",day:"2-digit",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).formatToParts(date);
  const get=(t:Intl.DateTimeFormatPartTypes)=>parts.find(p=>p.type===t)?.value||"";
  return{localDate:`${get("year")}-${get("month")}-${get("day")}`,minutes:Number(get("hour"))*60+Number(get("minute"))};
}

export function marketDate(now=new Date().toISOString()){return nyClock(now).localDate}

/**
 * Formal lifecycle review dates are US-market dates, not UTC dates. A named
 * NYSE session is not review-complete until its core close has passed.
 * Early-close days are deliberately treated as incomplete until 16:00 ET;
 * this is conservative (late), never an early gate.
 */
export function effectiveReviewSession(reviewDate:string){if(!isValidIsoMarketDate(reviewDate))return null;if(isNyseSession(reviewDate))return reviewDate;const d=new Date(`${reviewDate}T12:00:00Z`);let guard=0;do{d.setUTCDate(d.getUTCDate()+1);if(++guard>10)return null}while(!isNyseSession(d.toISOString().slice(0,10)));return d.toISOString().slice(0,10)}
export function nyseReviewBoundaryReached(reviewDate:string,now=new Date().toISOString()){
  const effective=effectiveReviewSession(reviewDate);if(!effective)return false;
  const clock=nyClock(now);
  if(clock.localDate>effective)return true;
  if(clock.localDate<effective)return false;
  return clock.minutes>=CLOSE_MINUTES;
}

export type NyseExecutionWindow="UPCOMING_OPEN"|"OPEN_PASSED"|"INVALID_SESSION";
export function nyseExecutionWindow(executionDate:string,now=new Date().toISOString()):NyseExecutionWindow{
  if(!DATE_RE.test(executionDate)||!isNyseSession(executionDate))return"INVALID_SESSION";
  const clock=nyClock(now);
  if(clock.localDate<executionDate)return"UPCOMING_OPEN";
  if(clock.localDate>executionDate)return"OPEN_PASSED";
  return clock.minutes<OPEN_MINUTES?"UPCOMING_OPEN":"OPEN_PASSED";
}

/**
 * Daily OHLC bars may be returned by a provider while the current session is
 * still trading. Current/future New York dates are rejected until the official close plus
 * 15 minutes. Verified early closes use 13:00 ET; review gates remain at 16:00.
 */
export function dailyBarIsComplete(barDate:string,now=new Date().toISOString(),graceMinutes=15){
  if(!isValidIsoMarketDate(barDate)||graceMinutes<0||!isNyseSession(barDate))return false;
  const clock=nyClock(now);
  if(barDate<clock.localDate)return true;
  if(barDate>clock.localDate)return false;
  return clock.minutes>=sessionCloseMinutes(barDate)+graceMinutes;
}

export function earliestLegalNyseOpen(signalDate:string,recordedAt:string){
  const theoretical=nextNyseSession(signalDate),{localDate,minutes}=nyClock(recordedAt);
  if(localDate<theoretical)return theoretical;
  if(localDate===theoretical)return minutes<OPEN_MINUTES&&isNyseSession(localDate)?theoretical:nextNyseSession(theoretical);
  if(isNyseSession(localDate)&&minutes<OPEN_MINUTES)return localDate;
  return nextNyseSession(localDate);
}

export function completedNyseSessionsSince(generatedAt:string,now=new Date().toISOString()){
  const start=nyClock(generatedAt),end=nyClock(now);if(end.localDate<start.localDate||Date.parse(now)<Date.parse(generatedAt))return Number.POSITIVE_INFINITY;
  let count=0,guard=0;const d=new Date(`${start.localDate}T12:00:00Z`);
  while(d.toISOString().slice(0,10)<=end.localDate&&guard++<4000){
    const date=d.toISOString().slice(0,10);
    if(isNyseSession(date)){
      const afterGeneration=date>start.localDate||(date===start.localDate&&start.minutes<sessionCloseMinutes(date));
      const completedByNow=date<end.localDate||(date===end.localDate&&end.minutes>=sessionCloseMinutes(date));
      if(afterGeneration&&completedByNow)count++;
    }
    d.setUTCDate(d.getUTCDate()+1);
  }
  return count;
}

export function upstreamWorkflowFresh(generatedAt:string|undefined,now=new Date().toISOString()){
  if(!generatedAt)return false;
  try{return completedNyseSessionsSince(generatedAt,now)===0}catch{return false}
}

export function marketDataLagSessions(marketDataDate:string|undefined,now=new Date().toISOString()){
  if(!marketDataDate||!isNyseSession(marketDataDate))return Number.POSITIVE_INFINITY;
  const end=nyClock(now);let latest=end.localDate;
  if(end.minutes<sessionCloseMinutes(latest)||!isNyseSession(latest)){const d=new Date(`${latest}T12:00:00Z`);do d.setUTCDate(d.getUTCDate()-1);while(!isNyseSession(d.toISOString().slice(0,10)));latest=d.toISOString().slice(0,10)}
  if(marketDataDate>latest)return Number.POSITIVE_INFINITY;
  if(marketDataDate===latest)return 0;
  let count=0,guard=0;const d=new Date(`${marketDataDate}T12:00:00Z`);
  while(d.toISOString().slice(0,10)<latest&&guard++<4000){d.setUTCDate(d.getUTCDate()+1);if(isNyseSession(d.toISOString().slice(0,10)))count++}
  return count;
}

export type MarketDataAvailability="CURRENT"|"UPDATE_PENDING"|"DELAYED"|"INVALID";
export function marketDataAvailability(marketDataDate:string|undefined,now=new Date().toISOString()):{state:MarketDataAvailability;lagSessions:number}{
  const lagSessions=marketDataLagSessions(marketDataDate,now);
  if(!Number.isFinite(lagSessions))return{state:"INVALID",lagSessions};
  if(lagSessions===0)return{state:"CURRENT",lagSessions};
  const clock=nyClock(now);
  const missingSession=marketDataDate?nextNyseSession(marketDataDate):null;
  const recoveryDeadline=missingSession?nextNyseSession(missingSession):null;
  const pending=lagSessions===1&&Boolean(recoveryDeadline)&&(
    clock.localDate<recoveryDeadline!||
    (clock.localDate===recoveryDeadline&&clock.minutes<OPEN_MINUTES)
  );
  return{state:pending?"UPDATE_PENDING":"DELAYED",lagSessions};
}

export function latestExpectedSession(now=new Date().toISOString()){
 let d=nyClock(now).localDate;
 for(let i=0;i<10;i++){
  if(dailyBarIsComplete(d,now))return d;
  const x=new Date(d+"T12:00:00Z");x.setUTCDate(x.getUTCDate()-1);d=x.toISOString().slice(0,10);
 }
 throw Error("CALENDAR_LOOKBACK_EXHAUSTED");
}
export function nextOpenTimestamp(date:string){
 if(!isNyseSession(date))throw Error("INVALID_SESSION");
 let ms=Date.parse(date+"T14:30:00Z");
 const minutes=nyClock(new Date(ms).toISOString()).minutes;
 ms+=(570-minutes)*60000;return new Date(ms).toISOString();
}
