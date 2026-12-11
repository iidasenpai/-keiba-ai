// 市場併用（Combined）確率の表示パネル。
// v12.9から本予想の順位自体がモデル50%＋市場50%の確率混合（温度16）になったため、
// この順位は本予想と一致する。発走前オッズが全出走馬分そろったレースでのみ表示する。
// 勝負レース（shobuRace.ts）は表示のみで、印・順位は変更しない。
export default function CombinedReferencePanel({probabilities,locked,shobu}:{probabilities:any,locked:boolean,shobu?:any}){
 const combined=probabilities?.models?.Combined;
 if(!combined||combined.status!=='ready'||!Array.isArray(combined.predictions)||!combined.predictions.length)return null;
 const rows=[...combined.predictions].sort((a,b)=>b.probability-a.probability||Number(a.umaban)-Number(b.umaban)).slice(0,8);
 const pct=shobu?.headProbability!==null&&shobu?.headProbability!==undefined?`${(Number(shobu.headProbability)*100).toFixed(1)}%`:null;
 return <section className="mx-3 mt-3 rounded-xl border border-teal-300 bg-teal-50 p-3 text-xs">
  <strong>市場併用（Combined）参考順位</strong>
  {shobu?.status==='shobu'&&<p className="mt-1 rounded bg-orange-100 px-2 py-1 font-black text-orange-900">🔥勝負レース（検証中）　◎{shobu.headUmaban}番 Combined勝率{pct}・ごま軸{shobu.gomaAxis}番と一致</p>}
  {shobu?.status==='not'&&<p className="mt-1 text-gray-600">勝負レース条件（◎Combined勝率30%以上＋ごま軸一致）：非該当（{shobu.reason}）</p>}
  <p className="mt-1 text-gray-600">モデル50%＋市場50%の併用確率です（温度16）。2026-12-07〜12-10正式157Rの前半/後半検証で両半とも改善したため、v12.9から本予想の順位にも同じ混合を使っています。{locked?'表示は保存時点の固定値です。':'レースを保存すると、この確率も一緒に固定保存されます。'}{shobu?.status==='shobu'?'勝負レースは表示のみで、印・順位は変えていません（閾値は200R程度の再現確認中）。':''}</p>
  <ol className="mt-2 space-y-1">{rows.map((h:any,i:number)=><li key={h.umaban} className="flex items-center justify-between rounded bg-white px-2 py-1"><span>{i+1}位　{h.umaban} {h.name}</span><b>{(Number(h.probability)*100).toFixed(1)}%</b></li>)}</ol>
 </section>;
}
