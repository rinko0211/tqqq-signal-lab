/** An advisory event only, emitted after the exact ops-state commit was pushed. */
import {retryPolicy} from '../lib/resilient-http.mjs';
import {requestText} from '../lib/resilient-http.mjs';
export async function notifyGold50({sha,token,fetcher=fetch}){
 if(!/^[a-f0-9]{40}$/.test(sha??''))throw Error('INVALID_PERSISTED_SHA');
 const base='https://raw.githubusercontent.com/rinko0211/tqqq-signal-lab/'+sha+'/github-pages/public/data/';
 const signal=JSON.parse(await requestText(fetcher,base+'signal.json',{stage:'GITHUB_SIGNAL'}));
 const status=JSON.parse(await requestText(fetcher,base+'status.json',{stage:'GITHUB_STATUS'}));
 if(!['latest','market_closed'].includes(signal.state)||status.actionStatus!=='success'||status.signalDate!==signal.dataDate)
  return {state:'UPSTREAM_NOT_READY',sent:false};
 // Successful allocation rows and delayed-audit rows are distinct durable receipts.
 const [live,audit]=await Promise.all(['ledger.jsonl','delivery-ledger.jsonl'].map(async file=>{
  try{return (await requestText(fetcher,'https://raw.githubusercontent.com/rinko0211/gold50-shadow-monitor/main/forward/'+file,
   {stage:'GITHUB_RECEIPTS',kind:'text'})).split(/\r?\n/).filter(Boolean).map(JSON.parse)}
  catch(e){if(['GITHUB_RECEIPTS_HTTP_404','GITHUB_RECEIPTS_EMPTY_BODY'].includes(e.diagnosticCode))return [];throw e}
 }));
 let entries=[{marketDataDate:signal.dataDate}];
 try{entries=JSON.parse(await requestText(fetcher,base+'signal-archive/index.json',{stage:'GITHUB_ARCHIVE'})).entries}
 catch(e){if(e.diagnosticCode!=='GITHUB_ARCHIVE_HTTP_404')throw e}
 if(!Array.isArray(entries))throw Error('ARCHIVE_INDEX_INVALID');
 const missing=entries.filter(e=>![...live,...audit].some(r=>r.marketDataDate===e.marketDataDate&&
  (!e.signalSha256||r.signalSha256===e.signalSha256)&&(!e.statusSha256||r.statusSha256===e.statusSha256)));
 if(!missing.length)return {state:'ACKNOWLEDGED',sent:false};
 if(!token)return {state:'CROSS_REPO_TOKEN_NOT_CONFIGURED',sent:false,marketDataDate:signal.dataDate};
 let code;
 for(let i=0;i<3;i++){
  try{
   const r=await fetcher('https://api.github.com/repos/rinko0211/gold50-shadow-monitor/dispatches',{
    method:'POST',redirect:'error',signal:AbortSignal.timeout(10000),
    headers:{Authorization:'Bearer '+token,Accept:'application/vnd.github+json','Content-Type':'application/json'},
    body:JSON.stringify({event_type:'tqqq-ops-state-persisted',client_payload:{sourceCommit:sha,marketDataDate:signal.dataDate,
     generatedAt:signal.generatedAt,unacknowledgedDates:missing.slice(-20).map(e=>e.marketDataDate),sourceRepository:'rinko0211/tqqq-signal-lab'}})});
   if(r.status===204)return {state:'NOTIFIED_AWAITING_RECEIPT',sent:true,marketDataDate:signal.dataDate,sourceCommit:sha};
   code='DISPATCH_HTTP_'+r.status;
   // POST retry is safe: receiver reads canonical snapshots and is idempotent.
   const policy=retryPolicy(r);
   if(!policy.retry||policy.waitMs>60000)throw Object.assign(Error(code),{permanent:true});
   if(policy.waitMs)await new Promise(resolve=>setTimeout(resolve,policy.waitMs));
  }catch(e){if(e.permanent)throw e;code=code??'DISPATCH_TIMEOUT'}
  if(i<2)await new Promise(r=>setTimeout(r,1000*2**i));
 }
 throw Error(code);
}
if(import.meta.url===new URL('file://'+process.argv[1]).href){
 console.log(JSON.stringify({notificationConfigured:Boolean(process.env.GOLD50_DISPATCH_TOKEN)}));
 console.log(JSON.stringify(await notifyGold50({sha:process.env.PERSISTED_STATE_SHA,token:process.env.GOLD50_DISPATCH_TOKEN})));
}
