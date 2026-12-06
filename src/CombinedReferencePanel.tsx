// 市場併用（Combined）確率の参照順位パネル（表示専用）。
// 発走前オッズが全出走馬分そろったレースでのみ表示する。オッズが無い・欠けている
// レースでは何も出さない（従来どおり）。保存される予想（印・順位）は一切変更しない。
export default function CombinedReferencePanel({probabilities,locked}:{probabilities:any,locked:boolean}){
 const combined=probabilities?.models?.Combined;
 if(!combined||combined.status!=='ready'||!Array.isArray(combined.predictions)||!combined.predictions.length)return null;
 const rows=[...combined.predictions].sort((a,b)=>b.probability-a.probability||Number(a.umaban)-Number(b.umaban)).slice(0,8);
 return <section className="mx-3 mt-3 rounded-xl border border-teal-300 bg-teal-50 p-3 text-xs">
  <strong>市場併用（Combined）参考順位</strong>
  <p className="mt-1 text-gray-600">モデル10%＋市場90%の併用確率です。固定保存済み102Rの検証では、モデル単独より◎1着・3着内・全捕捉のすべてで上回りました（1着 36.3%→41.2%）。これは最終確認のための参考順位で、保存される予想（印・順位）は変更しません。{locked?'表示は保存時点の固定値です。':'レースを保存すると、この確率も一緒に固定保存されます。'}</p>
  <ol className="mt-2 space-y-1">{rows.map((h:any,i:number)=><li key={h.umaban} className="flex items-center justify-between rounded bg-white px-2 py-1"><span>{i+1}位　{h.umaban} {h.name}</span><b>{(Number(h.probability)*100).toFixed(1)}%</b></li>)}</ol>
 </section>;
}
