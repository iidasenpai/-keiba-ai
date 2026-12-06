import {useState} from 'react';
import {VENUE_MODEL_VERSION,venueModelConfig,VENUE_MODEL_CONFIGS} from './venueModel';

// 会場別専用モデル（型）の状態表示パネル。
// 大井は OiModelPanel が馬ごとの材料まで担当するため、ここでは状態と全会場一覧だけを示す。
// 大井以外は、その会場の専用モデル順位（venueEvidence.referenceRank）の材料を併記する。
// 表示専用で、本予想（ブレンド）の順位・印には影響しない。
export default function VenueModelPanel({horses,meta,locked}:{horses:any[],meta:any,locked:boolean}){
 const [open,setOpen]=useState(false);
 const [listOpen,setListOpen]=useState(false);
 const c=venueModelConfig(meta.track);
 if(!c)return null;
 const isOi=c.track==='大井';
 const applied=horses.some(h=>h.venueModelVersion===VENUE_MODEL_VERSION);
 const staged=c.status==='staged';
 return <section className={`mx-3 mt-3 rounded-xl border p-3 text-xs ${staged?'border-amber-300 bg-amber-50':'border-emerald-300 bg-emerald-50'}`}>
 <strong>会場専用モデル（{c.track}）: {c.statusLabel}</strong>
 <p className="mt-2">{c.note}</p>
 {isOi
  ?<p className="mt-2">大井は基盤の最初の実装として、既存の大井専用モデル（oi-specialist-v1）が担当します。馬ごとの評価材料は上の大井パネルをご覧ください。</p>
  :locked&&!applied
   ?<p className="mt-2">この保存予想には会場専用モデルの併記を後付けしません。</p>
   :<p className="mt-2">このレースの本予想は通常計算（近走+基礎点ブレンド）です。{c.track}専用モデル（共通テンプレート: 近走指数中心・補正/学習/市場なし）の順位は各馬に「専用参考」として併記しますが、本予想は置き換えません。会場専用パラメータは検証が通るまで無効（デフォルト）です。{staged?'盛岡は検証で唯一プラスの兆しがあったため、段階導入中として併記を目立たせています。':''}</p>}
 {!isOi&&(!locked||applied)&&<details className="mt-2" open={open} onToggle={e=>setOpen(e.currentTarget.open)}><summary>馬ごとの評価材料（{c.track}専用）</summary>{open&&<>{horses.map(h=><p key={h.id} className="mt-1">{h.umaban} {h.name}：{h.venueEvidence?`近走 ${h.venueEvidence.recent==null?'不明':Number(h.venueEvidence.recent).toFixed(1)}${h.venueEvidence.referenceRank!=null?`／専用参考 ${h.venueEvidence.referenceRank}位`:''}／${h.venueEvidence.risks.join('・')}`:'専用計算の保存なし'}</p>)}</>}</details>}
 <details className="mt-2" open={listOpen} onToggle={e=>setListOpen(e.currentTarget.open)}><summary>会場別モデルの状態一覧</summary>{listOpen&&<>{VENUE_MODEL_CONFIGS.map(v=><p key={v.track} className="mt-1">{v.track}: {v.statusLabel} — {v.note}</p>)}</>}</details>
 </section>;
}
