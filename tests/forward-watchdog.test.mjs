import test from 'node:test';import assert from 'node:assert/strict';
import {recoveryDecision,dispatchObservation,latestRunFailed} from '../lib/forward-watchdog.mjs';
test('scheduler omission recovers only missing data; active runs and recent retries are not duplicated',()=>{
 const input={expected:'2026-12-21',covered:false,runs:[],now:10000000};
 assert.equal(recoveryDecision(input).dispatch,true);
 assert.equal(recoveryDecision({...input,covered:true}).dispatch,false);
 for(const status of ['queued','in_progress','waiting','pending','requested'])
  assert.equal(recoveryDecision({...input,runs:[{status}]}).state,'OBSERVATION_IN_FLIGHT');
 assert.equal(recoveryDecision({...input,runs:[{status:'completed',created_at:new Date(9999999).toISOString()}]}).state,'RETRY_COOLDOWN');
});
test('watchdog cannot dispatch strategy promotion, other repo or non-main workflow',async()=>{
 await assert.rejects(dispatchObservation(()=>assert.fail(),'rinko0211/tqqq-signal-lab','approve-production.yml','fixture'),/UNAUTHORIZED_WORKFLOW/);
 let observed;await dispatchObservation(async(url,opts)=>{observed={url,opts};return {status:204}},
 'rinko0211/tqqq-signal-lab','daily-signal.yml','fixture');
 assert.deepEqual(JSON.parse(observed.opts.body),{ref:'main'});assert.equal(observed.opts.redirect,'error');
});
test('new watchdog has no data writer or trading authority and uses main only',async()=>{
 const {readFile}=await import('node:fs/promises');const y=await readFile('.github/workflows/forward-watchdog.yml','utf8');
 assert.match(y,/contents: read/);assert.match(y,/actions: write/);assert.match(y,/persist-credentials: false/);
 assert.doesNotMatch(y,/contents: write|pages: write|id-token: write|git push|approve-production/);
});

test('recent reruns use run_started_at; a new validated code revision repairs failed health even with coverage',()=>{
 const now=Date.parse('2026-12-21T00:00:00Z');
 const input={expected:'2026-12-18',covered:true,healthFailed:true,now,runs:[{status:'completed',created_at:'2026-12-19T00:00:00Z',run_started_at:'2026-12-20T23:59:00Z'}]};
 assert.equal(recoveryDecision(input).state,'RETRY_COOLDOWN');
 assert.equal(recoveryDecision({...input,codeChanged:true}).state,'LATEST_FETCH_FAILED');
 assert.equal(recoveryDecision({...input,codeChanged:true,runs:[{status:'in_progress'}]}).dispatch,false);
 assert.equal(recoveryDecision({...input,healthFailed:false}).state,'CURRENT');
 assert.equal(recoveryDecision({...input,runs:[]}).dispatch,true);
});
test('rerun artifacts bind the writer and Pages deploy to the producing attempt without deleting history',async()=>{
 const {readFile}=await import('node:fs/promises');
 const pages=await readFile('.github/workflows/state-plane-deploy.yml','utf8');
 assert.match(pages,/name=github-pages-\$\{GITHUB_RUN_ID\}-\$\{GITHUB_RUN_ATTEMPT\}/);
 assert.ok(pages.includes('artifact_name: ${{ steps.artifact.outputs.name }}'));
 assert.ok(pages.includes('artifact_name: ${{ needs.build.outputs.artifact_name }}'));
 for(const p of ['daily-signal.yml','phase5-forward.yml','lifecycle-review.yml','approve-production.yml']){
  const y=await readFile('.github/workflows/'+p,'utf8');
  assert.ok(y.includes('candidate_artifact=state-candidate-${GITHUB_RUN_ID}-${GITHUB_RUN_ATTEMPT}'));
  assert.ok(y.includes('name: ${{ steps.capture.outputs.candidate_artifact }}'));
  assert.ok(y.includes('name: ${{ needs.generate.outputs.candidate_artifact }}'));
  assert.doesNotMatch(y,/delete-artifact|overwrite: true/);
 }
});

test('failed publication recovers current coverage, but an older failure cannot override the latest successful run',()=>{
 const failed={created_at:'2026-12-19T00:00:00Z',run_started_at:'2026-12-21T00:00:00Z',conclusion:'failure'};
 const success={created_at:'2026-12-20T12:00:00Z',run_started_at:'2026-12-20T12:00:00Z',conclusion:'success'};
 assert.equal(latestRunFailed([success,failed]),true);
 assert.equal(recoveryDecision({covered:true,healthFailed:latestRunFailed([failed]),runs:[],now:Date.parse('2026-12-21T01:00:00Z')}).dispatch,true);
 assert.equal(latestRunFailed([failed,{...success,run_started_at:'2026-12-21T00:01:00Z'}]),false);
 assert.equal(latestRunFailed([]),false);
});
