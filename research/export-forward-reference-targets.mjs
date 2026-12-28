import {readFileSync as read} from "node:fs";
import {datasetFromPayload,signals} from "../lib/engine.ts";
const [marketPath,ledgerPath]=process.argv.slice(2);
const days=datasetFromPayload(JSON.parse(read(marketPath,"utf8"))).days;
const freezes=JSON.parse(read(ledgerPath,"utf8")).freezes;
const target={};
for(const id of ["VS13","VS12","VT30"]){
 const f=freezes.find(x=>x.id===id);
 if(!f||!f.config)throw Error("frozen strategy missing");
 target[id]=signals(days,f.config).map(x=>[x.date,x.target]);
}
console.log(JSON.stringify(target));
