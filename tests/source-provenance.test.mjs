import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {checkedOutSourceSha} from '../lib/source-provenance.mjs';
test('rerunning an older workflow reports actual checked-out source separately from trigger SHA',()=>{
 const original=process.env.GITHUB_SHA;process.env.GITHUB_SHA='f'.repeat(40);
 try{
  const actual=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim();
  assert.equal(checkedOutSourceSha(),actual);assert.notEqual(checkedOutSourceSha(),process.env.GITHUB_SHA);
 }finally{if(original===undefined)delete process.env.GITHUB_SHA;else process.env.GITHUB_SHA=original}
});
