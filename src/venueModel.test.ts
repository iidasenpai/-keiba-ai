import {describe,it,expect} from 'vitest';
import {venueModel,venueModelConfig,VENUE_MODEL_CONFIGS,VENUE_MODEL_PARAMS,VENUE_MODEL_VERSION} from './venueModel';
const meta={track:'園田',distance:'1400',surface:'ダート',raceDate:'2026-11-20',raceNo:'1',scheduledStart:'2026-11-20T06:00:00Z'};
const run=(index:number,extra:any={})=>({index,source:'NAR',surface:'ダート',date:'2026-11-01',...extra});
const input=()=>Array.from({length:7},(_,i)=>({id:String(i+1),umaban:String(i+1),name:'馬'+(i+1),finish:'',_base:90-i*3,_recentIndex:100-i*5,recentRuns:[run(100-i*5),run(100-i*5),run(100-i*5)],_rank:i+1,_autoMark:'',_recentMeta:{usableCount:3}}));
describe('会場別専用モデル（型）venue-template-v1',()=>{
 it('大井では何もしない（既存の大井専用モデルが担当）',()=>{
  expect(venueModel(input(),{...meta,track:'大井'})).toBeNull();
 });
 it('基盤にない会場（JRA等）では何もしない',()=>{
  expect(venueModel(input(),{...meta,track:'東京'})).toBeNull();
  expect(venueModelConfig('東京')).toBeNull();
 });
 it('他会場では全馬に venueEvidence が付き、専用順位は近走指数順（同点は馬番順）',()=>{
  const out=venueModel(input(),meta)!;
  expect(out).toHaveLength(7);
  for(const h of out){expect(h.venueModelVersion).toBe(VENUE_MODEL_VERSION);expect(h.venueEvidence.track).toBe('園田');expect(h.venueEvidence.status).toBe('template');}
  const byRank=out.filter(h=>h.venueEvidence.referenceRank).slice().sort((a,b)=>a.venueEvidence.referenceRank-b.venueEvidence.referenceRank);
  expect(byRank.map(h=>h.umaban)).toEqual(['1','2','3','4','5','6','7']);
  const hs=input();hs[3]._recentIndex=hs[2]._recentIndex;hs[3].recentRuns=[run(90),run(90),run(90)];
  const tied=venueModel(hs,meta)!.filter(h=>h.venueEvidence.referenceRank).slice().sort((a,b)=>a.venueEvidence.referenceRank-b.venueEvidence.referenceRank);
  expect(tied.map(h=>h.umaban).slice(2,4)).toEqual(['3','4']);
 });
 it('本予想側の項目（_rank・印・スコア）は変更せず、入力も書き換えない',()=>{
  const hs=input();const before=JSON.stringify(hs);
  const out=venueModel(hs,meta)!;
  expect(JSON.stringify(hs)).toBe(before);
  for(let i=0;i<hs.length;i++){expect(out[i]._rank).toBe(hs[i]._rank);expect(out[i]._autoMark).toBe(hs[i]._autoMark);expect(out[i]._base).toBe(hs[i]._base);}
 });
 it('近走指数のない馬には専用順位を作らない',()=>{
  const hs=input();hs[6]._recentIndex=null;hs[6].recentRuns=[];
  const out=venueModel(hs,meta)!;
  expect(out[6].venueEvidence.referenceRank).toBeNull();
  expect(out[6].venueEvidence.risks.join('')).toContain('テンプレート');
 });
 it('会場ごとの状態が検証結果どおりに定義されている',()=>{
  expect(venueModelConfig('大井')!.status).toBe('adopted');
  expect(venueModelConfig('盛岡')!.status).toBe('staged');
  expect(venueModelConfig('船橋')!.status).toBe('insufficient');
  expect(venueModelConfig('川崎')!.status).toBe('insufficient');
  for(const t of ['門別','水沢','浦和','金沢','笠松','名古屋','園田','高知','佐賀'])expect(venueModelConfig(t)!.status).toBe('template');
  expect(VENUE_MODEL_CONFIGS).toHaveLength(15);
 });
 it('会場専用パラメータは全会場デフォルト（無効）のまま',()=>{
  for(const c of VENUE_MODEL_CONFIGS){
   expect(c.params.enabled).toBe(false);expect(c.params.alpha).toBeNull();
   expect(VENUE_MODEL_PARAMS[c.track]).toBe(c.params);
  }
 });
});
