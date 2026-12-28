import {sourceDetailIssues} from './evidenceReview';
import {useState,useMemo} from 'react';
import {planDraftUpdate} from './predictionUpdates';
import {eventKey} from './modelSafety';
import {prepareBatch} from './sourceImport';
import {shobuFromLock} from './shobuRace';
export default function BatchImportPanel({inbox,onImport,onOpen,onRun,ready,summary,records,running}:{inbox:any,onImport:(raw:any)=>void,onOpen:(draft:any)=>void,onRun:(drafts:any[],options?:any)=>void,ready:boolean,summary:any,records:any[],running?:boolean}){
 const labels={race:'出馬表',form:'詳細',standard:'標準指数',recent:'近5走',training:'調教',comment:'厩舎コメント'};
 const [error,setError]=useState(''),[reading,setReading]=useState(false),[allowIncomplete,setAllowIncomplete]=useState(false),[allowIncompleteDetails,setAllowIncompleteDetails]=useState(false),[allowIncompleteMarket,setAllowIncompleteMarket]=useState(false);
 const [open,setOpen]=useState(false);
 const batch=useMemo(()=>{try{return inbox?prepareBatch(inbox):null;}catch{return null;}},[inbox]);
 // 保存安定化(2026-12-25): 一括保存中は保存状態の再計算を止める。
 // 従来は1レース保存ごとに47件分の全件走査＋指紋計算が走り、
 // iPhone Safariのメモリ圧迫・タブ落ちの一因になっていた。
 const plans=useMemo(()=>open&&batch&&!running?new Map(batch.drafts.map(d=>[d.key,planDraftUpdate(records,d)])):new Map(),[records,batch,open,running]);
 const plan=(d:any)=>(plans.get(d.key) as any)||{canUpdate:false,reason:''};
 const savedMap=useMemo(()=>{const m=new Map<string,any[]>();for(const r of records){const k=eventKey(r);if(k){const a=m.get(k);if(a)a.push(r);else m.set(k,[r]);}}return m;},[records]);
 const savedFor=(d:any)=>savedMap.get(eventKey(d.meta)||'')||[];
 const detailMap=useMemo(()=>batch?new Map(batch.drafts.map(d=>[d.key,sourceDetailIssues(d)])):new Map(),[batch]);
 const read=async(e:any)=>{const f=e.target.files?.[0];e.target.value='';if(!f)return;setReading(true);setError('');try{
  if(f.size>32000000)throw Error('32MB以内のファイルを選んでください');
  const raw=JSON.parse(await f.text());prepareBatch(raw);setAllowIncomplete(false);setAllowIncompleteDetails(false);setAllowIncompleteMarket(false);onImport(raw);
 }catch(e){setError('読み込めません：'+e.message);}finally{setReading(false);}};
 return <section className="mx-3 mt-3 rounded-xl border border-sky-200 bg-white p-3 text-xs">
  <button type="button" className="w-full text-left font-black text-sky-900" aria-expanded={open} onClick={()=>setOpen(v=>!v)}>一括予想ファイルを読み込む {open?'▲':'▼'}</button>
  {open&&<>
  <p className="my-2 text-gray-600">ChatGPTから受け取ったJSONファイルを選びます。予想はこのアプリの現在の設定・ロジックで計算します。</p>
  <input aria-label="一括予想ファイル" type="file" accept=".json,application/json" onChange={read} disabled={reading||!ready}/>
  {error&&<p role="alert" className="mt-2 text-red-700">{error}</p>}
  {batch&&<>
   <p className="mt-2 font-bold">{batch.raceDate} 対象{batch.expectedTotal}レース · 取得済み{batch.drafts.length} · 取得失敗{batch.errors.length}</p>
   <p className="mt-1 text-gray-600">全頭・開催情報の照合済み。未取得項目は各レースに表示します。</p>
   {(()=>{const incomplete=batch.drafts.filter(d=>!d.market||d.market.status!=='complete');const complete=batch.drafts.length-incomplete.length;return incomplete.length>0?<p role="alert" className="mt-1 rounded border border-red-300 bg-red-50 p-2 font-bold text-red-900">オッズ完備 {complete}レース／未完備 {incomplete.length}レース（{incomplete.map(d=>`${d.meta.track}${d.meta.raceNo}R`).join('・')}）：未完備レースは市場混合が無効化され、モデル順位のまま固定されます。オッズ完備版のファイルを読み込み直すと「保存済み予想を更新」で市場混合ありに直せます（変更前の固定予想は履歴に残ります）。</p>:<p className="mt-1 font-bold text-green-800">オッズ完備 {complete}レース／未完備 0レース（市場混合が全レースで有効）。</p>;})()}
   {batch.drafts.some(d=>d.sources.training?.representation==='structured-workouts-v1')&&<p className="mt-1 font-bold text-orange-800">専門紙の調教を取得済み。該当レースは従来予想と調教補正候補を同時保存します。主予想の印は従来どおりです。</p>}
   <p className="mt-1 text-amber-800">新規保存は発走前の未保存レースが対象です。補完版を読み込んだら「保存済み予想を更新」を使います。結果登録済み・発走後は変更しません。</p>
   <label className="my-2 block text-amber-900"><input type="checkbox" checked={allowIncomplete} onChange={e=>setAllowIncomplete(e.target.checked)}/> 対象場の調教・厩舎コメントが未取得でも保存する</label>
   <label className="my-2 block text-red-900"><input type="checkbox" checked={allowIncompleteDetails} onChange={e=>setAllowIncompleteDetails(e.target.checked)}/> 過去走詳細の不足を確認して暫定保存する</label>
   {batch.drafts.some(d=>!d.market||d.market.status!=='complete')&&<label className="my-2 block rounded border border-red-300 bg-red-50 p-2 font-bold text-red-900"><input type="checkbox" checked={allowIncompleteMarket} onChange={e=>setAllowIncompleteMarket(e.target.checked)}/> オッズ未完備レースがあることを確認して保存する（市場混合なしで固定されます）</label>}
   {(()=>{const unsaved=batch.drafts.filter(d=>!savedFor(d).length);const savedCount=batch.drafts.length-unsaved.length;const marketBlocked=unsaved.some(d=>!d.market||d.market.status!=='complete')&&!allowIncompleteMarket;return <>
   {savedCount>0&&<p className="mt-1 font-bold text-sky-900">保存済み{savedCount}件はスキップし、未保存{unsaved.length}件だけを予想して保存します（途中で止まった場合の続き保存）。保存済みを新しいデータで直すときは「保存済み予想を更新」を使います。</p>}
   <button disabled={!ready||!unsaved.length||marketBlocked} onClick={()=>onRun(unsaved,{allowIncomplete,allowIncompleteDetails,allowIncompleteMarket})} className="my-2 rounded-lg bg-sky-700 px-4 py-2 font-bold text-white disabled:opacity-40">{savedCount>0?`未保存${unsaved.length}件を予想して保存`:'全レースを予想して保存'}</button>
   </>;})()}
   <button disabled={!ready||!batch.drafts.some(d=>plan(d).canUpdate)||(!allowIncompleteMarket&&batch.drafts.some(d=>plan(d).canUpdate&&(!d.market||d.market.status!=='complete')))} onClick={()=>onRun(batch.drafts.filter(d=>planDraftUpdate(records,d).canUpdate),{updateExisting:true,allowIncomplete,allowIncompleteDetails,allowIncompleteMarket})} className="my-2 ml-2 rounded-lg bg-amber-700 px-4 py-2 font-bold text-white disabled:opacity-40">保存済み予想を更新</button>
   <p className="mb-2 text-gray-600">更新対象 {batch.drafts.filter(d=>plan(d).canUpdate).length}件。入力し直すだけでは保存予想は変わりません。更新すると変更前の固定予想を履歴に残し、同じレースを1件として保存します。</p>
   <div className="max-h-80 overflow-auto">{batch.drafts.map(d=><div key={d.key} className="flex items-center justify-between gap-2 border-t py-2"><div><strong>{d.meta.track}{d.meta.raceNo}R</strong> {d.meta.startTime||'時刻未取得'} {d.sources.race.roster.length}頭{(detailMap.get(d.key)?.length||0)>0&&<span className="block font-bold text-red-800">詳細不足：{detailMap.get(d.key).length}頭。通過順等が取得されていません。</span>}{d.absent.length>0&&<span className="block text-amber-800">未取得：{d.absent.map(k=>labels[k]).join('・')}</span>}{!running&&savedFor(d).length>0&&<span className={plan(d).canUpdate?'block font-bold text-red-700':'block text-gray-600'}>保存状態：{plan(d).reason}</span>}{d.errors.length>0&&<span className="block text-amber-800">取得時の注意：{d.errors.join(' / ')}</span>}{d.market?.issues?.length>0&&<span className="block font-bold text-amber-800">オッズ注意：{d.market.issues.join(' / ')}</span>}{d.gomaAxis?<span className="block text-gray-600">ごま軸：{d.gomaAxis}番（勝負レース判定用・表示のみ）{(()=>{const s=savedFor(d).find(r=>r.predictionLock);const a=s?shobuFromLock(s.predictionLock):null;return a?.status==='shobu'?<span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 font-black text-orange-900">🔥勝負レース</span>:null;})()}</span>:null}</div><button disabled={!ready} onClick={()=>onOpen(d)} className="shrink-0 rounded border px-2 py-2">開いて予想</button></div>)}</div>
   {batch.errors.map(e=><p key={e.key} className="mt-1 text-red-700">{e.track}{e.raceNo}R：{e.message}</p>)}
  </>}
  {summary&&<div role="status" className="mt-3 border-t pt-2"><strong>今回の処理：保存{summary.results.filter(r=>r.ok).length}件 / 処理{summary.results.length}件{summary.cancelled?'（中止）':''}</strong><p>未処理{summary.total-summary.results.length}件</p>{summary.results.map((r,i)=><p key={i} className={r.ok?'text-green-800':'text-amber-800'}>{r.label}：{r.ok?'予測を固定して保存':r.error}</p>)}</div>}
  </>}
 </section>;
}
