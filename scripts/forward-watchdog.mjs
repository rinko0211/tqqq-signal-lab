import {readFile,appendFile} from 'node:fs/promises';
import {latestExpectedSession} from '../lib/market-calendar.ts';
import {recoveryDecision,dispatchObservation,latestRunFailed} from '../lib/forward-watchdog.mjs';
import {checkedOutSourceSha} from '../lib/source-provenance.mjs';
import {requestText} from '../lib/resilient-http.mjs';
const repo='rinko0211/tqqq-signal-lab',now=new Date().toISOString(),expected=latestExpectedSession(now);
const data='state/github-pages/public/data/',token=process.env.GH_TOKEN;
const read=async p=>JSON.parse(await readFile(data+p,'utf8'));
const sourceMainSha=checkedOutSourceSha();
const [forward,phase5,provider,phase5Status]=await Promise.all([read('forward-ledger.json'),read('phase-5-forward-ledger.json'),read('provider-attempt.json'),read('phase-5-forward-status.json')]);
const checks=[['daily-signal.yml',forward,['VS13-v1.0','VS12-v1.0','VT30-v1.0','TQQQ-BH-v1.0','QQQ-BH-v1.0'],provider.state!=='CURRENT',provider.sourceMainSha],
 ['phase5-forward.yml',phase5,['UPRO-SPBT-v1.0','SSO-SPBT-Scaled-v1.0','QLD-VS13-Scaled-v1.0'],['failed','partial'].includes(phase5Status.status),phase5Status.sourceMainSha]];
const result=[];
for(const [workflow,ledger,versions,healthFailed,lastAttemptSourceSha] of checks){
 const covered=versions.every(v=>ledger.records.some(r=>r.strategyVersion===v&&r.marketDataDate===expected&&r.dataStatus==='VALID'&&r.recordMode==='LIVE'));
 const runs=JSON.parse(await requestText(fetch,`https://api.github.com/repos/${repo}/actions/workflows/${workflow}/runs?per_page=10`,
 {headers:{Authorization:'Bearer '+token},stage:'GITHUB_RUNS'})).workflow_runs;
 const decision=recoveryDecision({expected,covered,healthFailed:healthFailed||latestRunFailed(runs),codeChanged:Boolean(lastAttemptSourceSha&&lastAttemptSourceSha!==sourceMainSha),runs,now:Date.parse(now)});
 if(decision.dispatch)await dispatchObservation(fetch,repo,workflow,token);
 result.push({workflow,covered,healthFailed,sourceMainSha,...decision});
}
console.log(JSON.stringify({heartbeat:now,expected,result,brokerOrderAllowed:false}));
if(process.env.GITHUB_STEP_SUMMARY)await appendFile(process.env.GITHUB_STEP_SUMMARY,JSON.stringify({heartbeat:now,expected,result},null,2)+'\n');
