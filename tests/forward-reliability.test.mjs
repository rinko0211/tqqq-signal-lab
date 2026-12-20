import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,writeFile,readFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {archiveSignal} from '../lib/signal-archive.mjs';
import {officialFetch} from '../lib/official-data.ts';
test('prospective archive preserves first capture and index across metadata regeneration',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tqqq-archive-')),root=new URL('file://'+dir+'/');
 const signal={dataDate:'2026-12-21',state:'latest',generatedAt:'2026-12-21T22:00:00Z'};
 const status={state:'latest',actionStatus:'success',signalDate:signal.dataDate,marketDataDate:signal.dataDate,errors:[]};
 await writeFile(new URL('signal.json',root),JSON.stringify(signal));await writeFile(new URL('status.json',root),JSON.stringify(status));
 assert.equal((await archiveSignal(root)).archived,true);
 const first=await readFile(new URL('signal-archive/2026-12-21/signal.json',root),'utf8');
 await writeFile(new URL('signal.json',root),JSON.stringify({...signal,generatedAt:'2026-12-22T12:00:00Z'}));
 assert.equal((await archiveSignal(root)).reason,'ALREADY_CAPTURED');
 assert.equal(await readFile(new URL('signal-archive/2026-12-21/signal.json',root),'utf8'),first);
 const index=JSON.parse(await readFile(new URL('signal-archive/index.json',root),'utf8'));assert.equal(index.entries.length,1);
});
test('provider pending does not become an archive observation',async()=>{
 const dir=await mkdtemp(join(tmpdir(),'tqqq-noarchive-')),root=new URL('file://'+dir+'/');
 await writeFile(new URL('signal.json',root),JSON.stringify({dataDate:'2026-12-21',state:'provider_pending'}));
 await writeFile(new URL('status.json',root),'{}');assert.equal((await archiveSignal(root)).archived,false);
});
test('official provider wrapper classifies permission refusal without raw HTML or token',async()=>{
 const saved=globalThis.fetch;globalThis.fetch=async()=>new Response('<html>secret</html>',{status:403});
 try{await assert.rejects(officialFetch('UPRO: Nasdaq','https://example.invalid',{}),e=>e.name==='ExternalDataUnavailableError'&&e.message==='UPRO_NASDAQ_HTTP_403')}
 finally{globalThis.fetch=saved}
});
test('verified early-close data uses grace; DST, holidays and future opens agree',async()=>{
 const {dailyBarIsComplete,latestExpectedSession,nextOpenTimestamp,earliestLegalNyseOpen}=await import('../lib/market-calendar.ts');
 assert.equal(dailyBarIsComplete('2026-11-27','2026-11-27T18:14:59Z'),false);
 assert.equal(latestExpectedSession('2026-11-27T18:15:00Z'),'2026-11-27');
 assert.equal(nextOpenTimestamp('2027-03-15'),'2027-03-15T13:30:00.000Z');
 assert.equal(nextOpenTimestamp('2026-12-21'),'2026-12-21T14:30:00.000Z');
 assert.equal(earliestLegalNyseOpen('2026-12-18','2026-12-21T14:30:00Z'),'2026-12-22');
});
test('post-persistence notification contains exact SHA/date; acknowledged delivery is not sent twice',async()=>{
 const {notifyGold50}=await import('../scripts/notify-gold50.mjs');const sha='a'.repeat(40);let sent;
 const s={dataDate:'2026-12-21',generatedAt:'2026-12-21T22:00:00Z',state:'latest'};
 const st={actionStatus:'success',signalDate:s.dataDate};let ack=false;
 const f=async(url,opts)=>{
  if(url.includes('api.github.com')){sent=JSON.parse(opts.body);return {status:204}}
  if(url.endsWith('/signal.json'))return new Response(JSON.stringify(s));
  if(url.endsWith('/status.json'))return new Response(JSON.stringify(st));
  if(url.endsWith('/signal-archive/index.json'))return new Response('',{status:404});
  if(url.endsWith('/ledger.jsonl'))return new Response(ack?JSON.stringify({marketDataDate:s.dataDate})+'\n':'',ack?{}:{status:404});
  return new Response('',{status:404});
 };
 const a=await notifyGold50({sha,token:'fixture',fetcher:f});assert.equal(a.sent,true);
 assert.equal(sent.client_payload.sourceCommit,sha);assert.equal(sent.client_payload.marketDataDate,s.dataDate);
 ack=true;sent=null;assert.equal((await notifyGold50({sha,token:'fixture',fetcher:f})).state,'ACKNOWLEDGED');assert.equal(sent,null);
 ack=false;assert.equal((await notifyGold50({sha,token:'',fetcher:f})).state,'CROSS_REPO_TOKEN_NOT_CONFIGURED');
});
test('VIX uses the canonical Cboe-published CSV endpoint without accepting arbitrary redirects',async()=>{
 const {CBOE_VIX_HISTORY_URL}=await import('../lib/official-data.ts');
 assert.equal(CBOE_VIX_HISTORY_URL,'https://cdn-api.cboe.com/api/global/us_indices/daily_prices/VIX_History.csv');
 const prior=globalThis.fetch;let requests=0;
 globalThis.fetch=async(url,options)=>{
  requests++;assert.equal(url,CBOE_VIX_HISTORY_URL);assert.equal(options.redirect,'error');
  return new Response('DATE,OPEN,HIGH,LOW,CLOSE\n12/18/2026,20,21,19,20\n',{headers:{'content-type':'text/csv'}});
 };
 try{
  const response=await officialFetch('VIX: Cboe',CBOE_VIX_HISTORY_URL,{},'csv');
  assert.match(await response.text(),/^DATE,OPEN,HIGH,LOW,CLOSE/);assert.equal(requests,1);
 }finally{globalThis.fetch=prior}
});
