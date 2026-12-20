/** workflow GITHUB_SHA can be older than the checked-out main on a rerun. */
import {execFileSync} from 'node:child_process';
export function checkedOutSourceSha(cwd=new URL('../',import.meta.url)){
 const sha=execFileSync('git',['rev-parse','HEAD'],{cwd,encoding:'utf8',timeout:5000,stdio:['ignore','pipe','ignore']}).trim();
 if(!/^[a-f0-9]{40}$/.test(sha))throw Error('SOURCE_CODE_SHA_UNVERIFIED');
 return sha;
}
