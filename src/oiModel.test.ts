import { describe, it, expect } from 'vitest';
import { oiModel, OI_MODEL_VERSION } from './oiModel';
const meta = { track: '大井', distance: '1200', surface: 'ダート', raceDate: '2026-12-29', raceNo: '1', scheduledStart: '2026-12-29T10:50:00+09:00' };
const run = (index: number) => ({ index, source: 'NAR', surface: 'ダート', date: '2026-12-01' });
const input = () => Array.from({ length: 7 }, (_, i) => ({
  id: String(i + 1), umaban: String(i + 1), name: '馬' + (i + 1), raceStatus: '',
  _recentIndex: 100 - i * 5, recentRuns: [run(100 - i * 5), run(100 - i * 5)],
  _trainingScore: null, _commentScore: null, odds: '',
}));
describe('大井専用モデル v2（市場混合・調教コメント・精度補正）', () => {
  it('版はoi-specialist-v2', () => { expect(OI_MODEL_VERSION).toBe('oi-specialist-v2'); });
  it('オッズ欠損時は市場混合せずモデル順位（近走順＋補正）', () => {
    const rows = oiModel(input(), meta)!;
    expect(rows.every(h => h._marketMixed === false)).toBe(true);
    expect(rows.find(h => h.umaban === '1')?._rank).toBe(1);
  });
  it('オッズ完備で市場50:50混合が効き順位が動く', () => {
    const hs = input().map((h, i) => ({ ...h, odds: ['50.0', '1.5', '30.0', '40.0', '60.0', '80.0', '90.0'][i] }));
    const rows = oiModel(hs, meta)!;
    expect(rows.every(h => h._marketMixed === true)).toBe(true);
    // 近走2位（95）が1.5倍の市場支持で◎へ
    expect(rows.find(h => h.umaban === '2')?._rank).toBe(1);
    expect(rows.find(h => h.umaban === '2')?.oiEvidence.marketMixed).toBe(true);
  });
  it('調教・コメント換算が専用点に重なる', () => {
    const hs = input(); hs[1] = { ...hs[1], _trainingScore: 91, _commentScore: 75 } as any;
    const rows = oiModel(hs, meta)!;
    const h2 = rows.find(h => h.umaban === '2');
    expect(h2?._trainingAdj).toBeCloseTo(3, 10);
    expect(h2?._commentAdj).toBeCloseTo(2, 10);
    expect(h2?._modelScore).toBeCloseTo(95 + 3 + 2, 10);
  });
  it('精度補正（弱気語・調教↗・近走3位内）が効く', () => {
    const hs = input();
    hs[0] = { ...hs[0], trainingNote: 'もう一追い欲しい →' } as any;
    hs[3] = { ...hs[3], trainingNote: '順調 ↗' } as any;
    const rows = oiModel(hs, meta)!;
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.weak).toBe(-6);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.recentTop3).toBe(2);
    expect(rows.find(h => h.umaban === '4')?._accuracyAdjDetail.arrow).toBe(1.5);
  });
  it('指数なし馬には点・順位を作らない', () => {
    const hs = input(); hs[6] = { ...hs[6], _recentIndex: null } as any;
    const rows = oiModel(hs, meta)!;
    expect(rows.find(h => h.umaban === '7')?._rank).toBeNull();
    expect(rows.find(h => h.umaban === '7')?._finalScore).toBeNull();
  });
  it('対象外距離では従来どおり参考順位の併記のみ', () => {
    const rows = oiModel(input(), { ...meta, distance: '1400' })!;
    expect(rows[0].oiEvidence.referenceRank).toBe(1);
    expect(rows[0]._rank).toBeUndefined();
  });
});
