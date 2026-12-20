/** Prospective first-capture archive. Does not reconstruct historical observations. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {createHash} from 'node:crypto';
const hash=x=>createHash('sha256').update(x).digest('hex');
export async function archiveSignal(root,now=new Date().toISOString()){
 const signalBytes=await readFile(new URL('signal.json',root),'utf8');
 const statusBytes=await readFile(new URL('status.json',root),'utf8');
 const signal=JSON.parse(signalBytes),status=JSON.parse(statusBytes),d=signal.dataDate;
 if(!/^\d{4}-\d{2}-\d{2}$/.test(d??'')||!['latest','market_closed'].includes(signal.state)||
  !['latest','market_closed'].includes(status.state)||status.actionStatus!=='success'||
  status.signalDate!==d||status.marketDataDate!==d||status.errors?.length)return {archived:false};
 const indexPath=new URL('signal-archive/index.json',root);
 let index;try{index=JSON.parse(await readFile(indexPath,'utf8'))}catch(e){if(e.code!=='ENOENT')throw e;index={schemaVersion:1,prospectiveOnly:true,entries:[]}}
 if(index.schemaVersion!==1||index.prospectiveOnly!==true||!Array.isArray(index.entries))throw Error('ARCHIVE_INDEX_INVALID');
 if(index.entries.some(e=>e.marketDataDate===d))return {archived:false,reason:'ALREADY_CAPTURED'};
 if(index.entries.at(-1)?.marketDataDate>=d)throw Error('ARCHIVE_OUT_OF_ORDER');
 const dir=new URL('signal-archive/'+d+'/',root);await mkdir(dir,{recursive:true});
 await writeFile(new URL('signal.json',dir),signalBytes,{flag:'wx'});
 await writeFile(new URL('status.json',dir),statusBytes,{flag:'wx'});
 index.entries.push({marketDataDate:d,generatedAt:signal.generatedAt,capturedAt:now,
  signalSha256:hash(signalBytes),statusSha256:hash(statusBytes)});
 await writeFile(indexPath,JSON.stringify(index,null,2)+'\n');
 return {archived:true,marketDataDate:d};
}
