import {finite} from './modelSafety';
import {specialistRows} from './oiModel';

// 会場別専用モデルの「型」（枠組み）。venue-template-v1
//
// 設計意図（ユーザー決定 2026-12-07）: このアプリは各会場ごとの専用モデルを持つ。
// ただし会場別バックテスト（venue-models-backtest.md）の結論により、
// 会場ごとにパラメータを最適化する方式は未使用データで現行ブレンドを上回らず（過学習）、
// 大井モデルの「型」をパラメータなしで一律適用する形がブレンドと互角だった。
// そのため本基盤では:
// - 全会場の専用モデルは共通テンプレート（oiModel.ts の specialistRows、そのまま）で順位を計算する。
// - 専用順位は本予想（ブレンド）への「参考併記」であり、本予想の順位・印は一切変えない。
// - 会場専用パラメータは受け皿（VENUE_MODEL_PARAMS）だけを用意し、全会場デフォルト（無効）のままにする。
//   データが溜まって検証が通った会場から、将来ここを有効化する。
// - 大井は基盤の最初の実装として既存の大井専用モデル（oi-specialist-v1）が担当し、
//   1200/1600mでは従来どおり本予想を置き換える。本モジュールは大井では何もしない。
export const VENUE_MODEL_VERSION='venue-template-v1';
export const VENUE_MODEL_BUILD='venue-template-v1-20261207';

export type VenueModelStatus='adopted'|'staged'|'template'|'insufficient';
export interface VenueModelParams{
 // 会場専用パラメータの受け皿。初期値は全会場デフォルト（enabled=false＝テンプレートどおり）。
 // 計算はこのパラメータをまだ読まない。検証が通った会場だけを将来有効化すること。
 enabled:boolean;
 alpha:number|null;       // 基礎点と近走指数の比重（null＝テンプレートどおり）
 sprintAlpha:number|null; // 距離帯別α（短距離、null＝未設定）
 longAlpha:number|null;   // 距離帯別α（中長距離、null＝未設定）
}
export interface VenueModelConfig{
 track:string;
 status:VenueModelStatus;
 statusLabel:string;
 note:string; // バックテストに基づく現状の根拠（短文）
 params:VenueModelParams;
}
const defaultParams=():VenueModelParams=>({enabled:false,alpha:null,sprintAlpha:null,longAlpha:null});
const cfg=(track:string,status:VenueModelStatus,statusLabel:string,note:string):VenueModelConfig=>({track,status,statusLabel,note,params:defaultParams()});

// 状態の定義:
// adopted    … 専用モデル本採用（大井のみ。oiModel.ts が担当）
// staged     … 段階導入中（検証で改善の兆しがあり、併記を目立たせる）
// template   … テンプレート適用中（専用順位を参考併記。会場パラメータは未検証のため無効）
// insufficient … 検証待ち（データ不足。専用順位は参考値として併記するが、判断材料にしない）
export const VENUE_MODEL_CONFIGS:VenueModelConfig[]=[
 cfg('大井','adopted','専用モデル本採用（1200/1600m）','基盤の最初の実装。専用距離89Rで検証済み（◎1着36.0%・全捕捉41.6%）。他距離は参考併記。'),
 cfg('盛岡','staged','段階導入中','検証で唯一プラスの兆し（評価38Rで全捕捉 52.6%→57.9%、◎は同等）。ただし証拠は弱く、併記での段階導入が限度。'),
 cfg('門別','template','テンプレート適用中','評価71R。会場フィットは後半で再現しなかったため、パラメータは無効のまま。'),
 cfg('水沢','template','テンプレート適用中','評価35R。会場専用との差は1R分で、裏付けなし。'),
 cfg('浦和','template','テンプレート適用中','評価47R。会場フィットはブレンドと完全一致。南関の弱さは専用化では改善しなかった。'),
 cfg('金沢','template','テンプレート適用中','評価71R。会場フィットは◎1着でブレンドを下回った。'),
 cfg('笠松','template','テンプレート適用中','評価49R。前半の最適値は後半で再現しなかった。'),
 cfg('名古屋','template','テンプレート適用中','評価74R。前半の最適値は後半で裏目に出た。'),
 cfg('園田','template','テンプレート適用中','評価99R。会場フィットは◎1着でブレンドを下回った。'),
 cfg('高知','template','テンプレート適用中','評価56R。前半の最適値は後半で再現しなかった。'),
 cfg('佐賀','template','テンプレート適用中','評価54R。会場フィットはブレンドと完全一致。'),
 cfg('船橋','insufficient','検証待ち（データ不足）','データは1開催分のみ（評価28R）。会場の特性と開催の特性を分離できない。'),
 cfg('川崎','insufficient','検証待ち（データ不足）','データは1開催分のみ（評価22R）。判断不能。'),
 cfg('姫路','insufficient','検証待ち（データなし）','検証対象期間に対象レースのデータがない。'),
 cfg('帯広','insufficient','検証待ち（データなし）','ばんえい。検証対象期間に対象レースのデータがない。'),
];
const CONFIG_BY_TRACK=new Map(VENUE_MODEL_CONFIGS.map(c=>[c.track,c]));
export const venueModelConfig=(track:any):VenueModelConfig|null=>CONFIG_BY_TRACK.get(String(track??''))??null;
// 将来の会場専用パラメータの置き場（会場→パラメータ）。全会場デフォルトで、計算はまだ参照しない。
export const VENUE_MODEL_PARAMS:Record<string,VenueModelParams>=Object.fromEntries(VENUE_MODEL_CONFIGS.map(c=>[c.track,c.params]));

const risksFor=(c:VenueModelConfig):string[]=>{
 if(c.status==='insufficient')return ['この会場は検証データが不足しているため、専用順位は参考値です','会場専用パラメータは未検証・無効（テンプレートのみ）'];
 if(c.status==='staged')return ['段階導入中: 検証では全捕捉のみ改善の兆し（証拠は弱い）','専用方式の順位は参考として併記・本予想は置き換えません'];
 return ['会場専用パラメータは未検証・無効（テンプレートのみ）','専用方式の順位は参考として併記・本予想は置き換えません'];
};

// 大井以外の会場について、共通テンプレートで計算した専用順位を venueEvidence として返す。
// oiModel の対象外距離の併記と同じ形。本予想の行そのものは変更せず、呼び出し側が証拠だけをマージする。
export function venueModel(horses:any[],meta:any){
 const c=venueModelConfig(meta?.track);
 if(!c||c.track==='大井')return null; // 大井は oiModel.ts の専用モデルが担当（従来どおり）
 const reference=new Map(specialistRows(horses,meta).map(h=>[String(h.id),h]));
 return horses.map(h=>{
  const ref=reference.get(String(h.id));
  return {...h,venueModelVersion:VENUE_MODEL_VERSION,venueEvidence:{
   version:VENUE_MODEL_VERSION,track:c.track,status:c.status,statusLabel:c.statusLabel,
   recent:finite(h._recentIndex),base:finite(h._base),
   usableCount:h._recentMeta?.usableCount??null,
   referenceRank:ref?ref._rank:null,referenceScore:ref?ref._winScore:null,
   risks:risksFor(c),
  }};
 });
}
