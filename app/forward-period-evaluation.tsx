"use client";
import {useMemo,useState} from "react";
import type {ForwardLedger} from "../lib/forward";
import type {Phase5Ledger} from "../lib/phase5-forward";
import type {GoldEvidence} from "../lib/gold-forward-evidence";
import type {GoldModelEvidence} from "../lib/gold-performance-evidence";
import {HISTORICAL_REFERENCE,HISTORICAL_REFERENCE_PERIOD} from "../lib/forward-historical-reference";
import {BENCHMARK_ID,GOLD_ID,MIN_VOL_RETURNS,commonMetrics,evaluationSeries,goldSegmentSummaries,individualMetrics,splitCommon} from "../lib/forward-period-evaluation";
const pct=(n:number|null|undefined)=>n==null?"—":(100*n).toFixed(2)+"%";
type Props={tqqq:ForwardLedger|null;phase5:Phase5Ledger|null;gold:GoldEvidence;risk:GoldModelEvidence};
export function ForwardPeriodEvaluation({tqqq,phase5,gold,risk}:Props){
 const all=useMemo(()=>evaluationSeries(tqqq,phase5,gold,risk),[tqqq,phase5,gold,risk]);
 const [excluded,setExcluded]=useState<string[]>([]);
 const [window,setWindow]=useState<"latest"|"longest">("latest");
 const benchmark=all.find(s=>s.id===BENCHMARK_ID);
 const group=all.filter(s=>!excluded.includes(s.id));
 const ready=all.length===9&&tqqq?.freezes.length===5&&phase5?.freezes.length===3;
 const runs=ready?splitCommon(group):[];
 const common=window==="latest"?runs.at(-1):[...runs].sort((a,b)=>b.dates.length-a.dates.length||b.to.localeCompare(a.to))[0];
 const gs=goldSegmentSummaries(risk);
 return <section className="unifiedForward">
  <h3>期間を揃えたForward参考評価</h3>
  <p className="note">LIVE・VALIDかつ次の市場寄付前に観測済みの実記録だけを使用。欠測・遅延・Gold50のリセットを跨ぎません。終値評価、初日終値=100、税・為替なし。正式ランキングや売買判断ではありません。</p>
  <h4>固有期間：観測品質と連続区間</h4>
  <div className="table unifiedTable"><table><thead><tr><th>Version</th><th>観測開始〜最新</th><th>有効 / 期待</th><th>期限内</th><th>最近の連続区間</th><th>同区間損益 / DD</th><th>隣接日年率変動</th><th>QQQとの差（区間）</th></tr></thead><tbody>
  {all.map(s=>{const r=individualMetrics(s,benchmark);return <tr key={s.id}><td>{s.id}</td><td>{s.start}〜{s.latest??"—"}</td><td>{s.observations}/{s.expected} ({s.expected?pct(s.observations/s.expected):"—"})</td><td>{s.timely}</td><td>{r.latest? r.latest.from+"〜"+r.latest.to+" ("+r.latest.dates.length+"日)":s.error??"—"}</td><td>{pct(r.latestMetrics?.return)} / {pct(r.latestMetrics?.dd)}</td><td>{pct(r.vol)} ({r.returnSamples}変化)</td><td>{pct(r.excess)}{r.benchmarkInterval?<small>{r.benchmarkInterval.from}〜{r.benchmarkInterval.to}</small>:null}</td></tr>})}
  </tbody></table></div>
  <p className="note">年率換算変動は隣接する有効な終値差が{MIN_VOL_RETURNS}本未満なら保留。CAGR・Sharpe等の正式評価は短期観測では保留。既存の素の台帳集計は上表とは異なり、欠測・遅延を含むモデル参考値です。</p>
  <h4>Gold50：価格モデルの区間別評価</h4>
  {risk.ok&&risk.status?.state==="CHECK_DATA"&&gs.length>0?<p className="warningNote">価格更新待ち。比較に使う価格記録は最終評価日（{risk.status.lastMarketDate}）までです。</p>:null}
  {gs.length?<div className="table unifiedTable"><table><thead><tr><th>独立評価区間</th><th>日数</th><th>区間損益（開始100）</th><th>区間Max DD</th><th>モデル注文脚数</th></tr></thead><tbody>{gs.map(s=><tr key={s.from}><td>{s.from}〜{s.to}</td><td>{s.count}</td><td>{pct(s.modelReturn)}</td><td>{pct(s.maxDd)}</td><td>{s.orders}</td></tr>)}</tbody></table></div>:<p>価格評価待ち：{risk.reason??"未観測"}</p>}
  <p className="note">価格モデルは{risk.ok?risk.rows.length:0}日・{gs.length}区間。各区間は欠測後に100から再開するため通算損益・通算DDは未確定。異なる区間を連結しません。</p>
  <h4>共通期間：比較グループを選択</h4>
  <div className="unifiedFilter" role="group" aria-label="共通期間のグループ">
  <button type="button" onClick={()=>setExcluded([])}>既存9系列</button>
  <button type="button" onClick={()=>setExcluded(all.filter(s=>s.id===GOLD_ID).map(s=>s.id))}>既存8系列</button>
  <button type="button" onClick={()=>setExcluded(all.filter(s=>s.id!==GOLD_ID&&s.id!=="VS13-v1.0").map(s=>s.id))}>Gold50 / VS13</button>
  <button type="button" onClick={()=>setExcluded(all.filter(s=>![GOLD_ID,BENCHMARK_ID,"TQQQ-BH-v1.0"].includes(s.id)).map(s=>s.id))}>Gold50 / QQQ / TQQQ</button>
  </div>
  <div className="unifiedFilter" role="group" aria-label="比較系列の選択">{all.map(s=><label key={s.id}><input type="checkbox" checked={!excluded.includes(s.id)} onChange={e=>setExcluded(old=>e.target.checked?old.filter(x=>x!==s.id):[...old,s.id])}/>{s.label}</label>)}</div>
  <div className="unifiedFilter" role="group" aria-label="期間の選択"><button type="button" aria-pressed={window==="latest"} onClick={()=>setWindow("latest")}>最新連続</button><button type="button" aria-pressed={window==="longest"} onClick={()=>setWindow("longest")}>最長連続</button></div>
  {common&&common.dates.length>=2?<><p className="note">{common.from}〜{common.to}（{common.dates.length}観測日、独立共通区間{runs.length}本）。開始時100に正規化。期間は選択グループだけで決定します。</p>
  <div className="table unifiedTable"><table><thead><tr><th>Version</th><th>終値指数</th><th>損益</th><th>Max DD</th><th>年率変動</th><th>約定 / 脚数</th><th>平均目標配分（株 / 金 / 現金）</th></tr></thead><tbody>
  {group.map(s=>{const m=commonMetrics(s,common);return <tr key={s.id}><td>{s.id}</td><td>{m?.finalIndex.toFixed(2)??"—"}</td><td>{pct(m?.return)}</td><td>{pct(m?.dd)}</td><td>{pct(m?.vol)}</td><td>{m?.orders??"—"}</td><td>{m?.allocation.map(pct).join(" / ")??"—"}</td></tr>})}</tbody></table></div></>:<p className="warningNote">選択した全系列で2日以上の真正・期限内連続記録が揃っていません。欠測を補完せず評価を保留します。</p>}
  <p className="note">Gold50は前日確定目標、他系列は当日確定目標。注文脚数の定義も異なります。Gold50に未観測区間があるため、全期間の正式順位は引き続き未確定です。</p>
  <h4>Historical参考値（Forwardと別計算）</h4>
  <p className="note">{HISTORICAL_REFERENCE_PERIOD.from}〜{HISTORICAL_REFERENCE_PERIOD.to}の共通期間。終値判定・翌営業日始値・8bp／脚・USD。GLDは配当調整を照合し、他のETFは価格リターンです。2026-04-20のGLD・SSOに不完全足があるため共通期間を前営業日で区切りました。税・為替・既存Forwardの観測データは含みません。水面下日数は未回復期間を含む連続取引日です。</p>
  <div className="table unifiedTable"><table><thead><tr><th>Version</th><th>CAGR</th><th>Max DD</th><th>Sharpe</th><th>Sortino</th><th>Calmar</th><th>最大水面下日数</th><th>2020急落</th><th>2022年</th></tr></thead><tbody>{all.map(s=>{const h=HISTORICAL_REFERENCE.find(v=>v.id===s.id);return <tr key={s.id}><td>{s.id}</td>{h?<><td>{pct(h.cagr)}</td><td>{pct(h.dd)}</td><td>{h.sharpe.toFixed(2)}</td><td>{h.sortino.toFixed(2)}</td><td>{h.calmar.toFixed(2)}</td><td>{h.recovery_sessions}</td><td>{pct(h.crash2020)}</td><td>{pct(h.y2022)}</td></>:<td colSpan={8}>独立再現に必要な原価格未取得・評価保留</td>}</tr>})}</tbody></table></div>
 </section>
}
