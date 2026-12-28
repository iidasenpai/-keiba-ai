import {finite,nonStarter,fieldProbabilities} from './modelSafety';
import {accuracyAdjustments,MARKET_TEMPERATURE,MARKET_WEIGHT} from './mainRanking';
import {cappedOddsValue} from './marketSnapshot';
export const OI_MODEL_VERSION='oi-specialist-v2';
export const OI_MODEL_BUILD='oi-specialist-v2-accuracy-20261229';
export const oiMode=(distance:any)=>[1200,1600].includes(Number(distance))?'大井専用・近走中心＋市場混合':Number(distance)===1400?'1400m・従来計算を継続':'専用検証不足・従来計算を継続';
const median=(xs:number[])=>{const s=[...xs].sort((a,b)=>a-b);return s.length%2?s[(s.length-1)/2]:(s[s.length/2-1]+s[s.length/2])/2;};
const OI_MARKS=['◎','○','▲','△','△','☆','☆','☆'];
// 専用方式（近走指数のみ）で採点・順位付けした行を返す。1200/1600mの本採用と、
// 対象外距離での「参考順位」の算出で同じ計算を使う。
// 会場別専用モデルの共通テンプレートでもあるため export する（venueModel.ts が利用）。
// テンプレートの定義: ①近走指数中心 ②補正・学習・市場を混ぜない
// ③上位2頭は勝ちスコア、以下は複勝スコア（13頭以上では同馬場近走中央値を0.15混ぜる）
// ④同点は馬番順のみ。
export function specialistRows(horses:any[],meta:any){
 const at=Date.parse(meta.scheduledStart||meta.referenceAt||''),activeN=horses.filter(h=>!nonStarter(h)).length;
 const rows=horses.map(h=>{
  const recent=finite(h._recentIndex),runs=(Array.isArray(h.recentRuns)?h.recentRuns:[]).slice(0,5).filter(r=>finite(r.index)!==null&&r.surface===meta.surface&&(!(r.date||r.raceDate)||Number.isFinite(at)&&Date.parse((r.date||r.raceDate)+'T00:00:00+09:00')<at));
  const base=nonStarter(h)||recent===null?null:recent;
  const place=base===null?null:activeN>=13&&runs.length>=3?base+.15*(median(runs.map(r=>Number(r.index)))-base):base;
  const risks:string[]=[];
  if(recent===null)risks.push('比較可能な近走指数なし・判断困難');else if(runs.length<3)risks.push('近走3走未満');
  if(runs.some(r=>!r.date&&!r.raceDate))risks.push('近走の日付未確認');
  const parts={recentAdj:0,transferAdj:0,paceAdj:0,jockeyAdj:0,styleCourseAdj:0,trainingAdj:0,commentAdj:0,layoffAdj:0,bodyAdj:0,formAdj:0,reliabilityAdj:0,funabashiAdj:0,suitabilityAdj:0};
  return {...h,_base:base,_coreWeights:{best:0,avg5:base===null?0:1,dist:0,course:0},_contextAdj:0,_contextComponents:parts,_contextScale:1,_contextShrink:1,_rawContextAdj:0,_recentAdj:0,_transferAdj:0,_paceAdj:0,_jockeyLearnAdj:0,_styleCourseAdj:0,_trainingAdj:0,_commentAdj:0,_bodyAdj:0,_formAdj:0,_reliabilityAdj:0,_funabashiAdj:0,_layoffAdj:0,_suitabilityAdj:0,_rawScore:base,_abilityScore:base,_headAdj:0,_marketAnchorAdj:0,_winAdj:0,_placeAdj:0,_himoAdj:place===null||base===null?0:place-base,_winScore:base,_selectionScore:base,_placeScore:place,_finalScore:base,_rank:null,_unknownAbility:base===null&&!nonStarter(h),oiModelVersion:OI_MODEL_VERSION,oiEvidence:{mode:oiMode(meta.distance),recent,base,placeScore:place,usableCount:runs.length,weights:{best:0,avg5:1,dist:0,course:0},risks},uncertainty:risks};
 });
 // Ties use horse number only; legacy learning or market support cannot leak into the new ranking.
 const headOrder=rows.filter(h=>h._winScore!==null).sort((a,b)=>b._winScore-a._winScore||Number(a.umaban)-Number(b.umaban));
 const heads=headOrder.slice(0,2),ids=new Set(heads.map(h=>h.id));
 const tail=headOrder.filter(h=>!ids.has(h.id)).sort((a,b)=>b._placeScore-a._placeScore||Number(a.umaban)-Number(b.umaban));
 const ranks=new Map([...heads,...tail].map((h,i)=>[h.id,i+1]));
 return rows.map(h=>({...h,_rank:ranks.get(h.id)??null,_preHimoRank:headOrder.findIndex(x=>x.id===h.id)+1||null}));
}
export function oiModel(horses:any[],meta:any){
 if(meta.track!=='大井')return null;
 const d=Number(meta.distance),direct=[1200,1600].includes(d);
 if(!direct){
  // 対象外距離では専用方式で置き換えず、順位だけを参考値として証拠に併記する（段階導入）。
  const reference=new Map(specialistRows(horses,meta).map(h=>[String(h.id),h]));
  return horses.map(h=>{const ref=reference.get(String(h.id));return {...h,oiModelVersion:OI_MODEL_VERSION,oiEvidence:{mode:oiMode(d),recent:finite(h._recentIndex),base:finite(h._base),weights:h._coreWeights||{},usableCount:h._recentMeta?.usableCount??null,referenceRank:ref?ref._rank:null,referenceScore:ref?ref._winScore:null,risks:['この距離の専用配分は未採用・従来計算を使用','専用方式の順位は参考として併記']}};});
 }
 // v2（2026-12-29承認）: 専用点（近走指数、13頭以上は近走中央値を15%混合した
 // 相手点）に、通常レースと同じ調教・コメント換算と市場50:50幾何混合
 // （温度16）、精度補正（mainRanking.accuracyAdjustments）を重ねる。
 // 旧v1は近走指数のみで市場・調教・コメントを一切使わず、大井の弱さの
 // 有力候補だった。オッズが全出走馬分そろわないレースでは市場混合せず
 // モデル順位にフォールバック（通常レースと同じ）。指数なし馬は従来どおり
 // 点を作らない（未知ラベル維持）。specialistRows 自体は参考順位・会場
 // テンプレート用に不変。
 const clamp=(x:number,l:number,u:number)=>Math.max(l,Math.min(u,x));
 const rows=specialistRows(horses,meta);
 const active=rows.filter(h=>!nonStarter(h));
 const oddsOf=(h:any)=>cappedOddsValue(h?.odds);
 const marketReady=active.length>=2&&active.every(h=>oddsOf(h)!==null);
 const medianLogOdds=marketReady?active.map(h=>Math.log(oddsOf(h)!)).sort((a,b)=>a-b)[Math.floor(active.length/2)]:0;
 const modeled=rows.map(h=>{
  if(h._placeScore===null||h._placeScore===undefined)return {...h,_modelScore:null,_blendScore:null,_marketMixed:false};
  const training=finite(h._trainingScore),comment=finite(h._commentScore);
  const trainingAdj=training===null?0:clamp((training-70)/7,-2.8,3.2);
  const commentAdj=comment===null?0:clamp((comment-55)/10,-2.2,2.8);
  const model=h._placeScore+trainingAdj+commentAdj;
  const odds=oddsOf(h);
  const blend=marketReady&&odds!==null?model-(MARKET_TEMPERATURE*MARKET_WEIGHT/(1-MARKET_WEIGHT))*(Math.log(odds)-medianLogOdds):model;
  return {...h,_modelScore:model,_blendScore:blend,_marketMixed:marketReady,_trainingAdj:trainingAdj,_commentAdj:commentAdj,
   _contextAdj:trainingAdj+commentAdj,_contextComponents:{...h._contextComponents,trainingAdj,commentAdj}};
 });
 const accuracy=accuracyAdjustments(modeled,meta,marketReady);
 const adjusted=modeled.map(h=>{
  if(h._blendScore===null)return {...h,_accuracyAdj:0,_accuracyAdjDetail:null,_selectionScore:null,_winScore:null,_placeScore:null,_finalScore:null,predictedScore:null,_rank:null,_autoMark:''};
  const {adj,detail}=accuracy.get(String(h.id))||{adj:0,detail:null};
  const final=h._blendScore+adj;
  return {...h,_accuracyAdj:adj,_accuracyAdjDetail:detail,_himoAdj:0,_selectionScore:final,_winScore:final,_placeScore:final,_finalScore:final,predictedScore:final,
   oiEvidence:{...h.oiEvidence,marketMixed:marketReady,trainingAdj:h._trainingAdj,commentAdj:h._commentAdj,accuracyAdj:adj}};
 });
 const sorted=adjusted.filter(h=>h._finalScore!==null).slice().sort((a,b)=>b._finalScore-a._finalScore||Number(a.umaban)-Number(b.umaban));
 const rankMap=new Map(sorted.map((h,i)=>[String(h.id),i+1]));
 const refs=fieldProbabilities(adjusted);
 const markLimit=active.length>=13?8:6;
 return adjusted.map(h=>{const rank=rankMap.get(String(h.id))??null,ref=refs.get(String(h.id||h.umaban));
  return {...h,_rank:rank,_preHimoRank:rank,_autoMark:rank&&rank<=markLimit?OI_MARKS[rank-1]:'',_rankWinRate:null,_rankPlaceRate:null,_winRate:ref?.win??0,_placeRate:ref?.place??0,_probabilityLabel:'未校正のモデル参考率'};});
}
