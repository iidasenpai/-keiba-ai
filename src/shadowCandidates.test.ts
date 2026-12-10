import { describe, it, expect } from 'vitest';
import { shadowRankings, SHADOW_CANDIDATES } from './shadowCandidates';
import { calculateMainRanking } from './mainRanking';
import { buildMarketSnapshot, isCappedOdds, cappedOddsValue } from './marketSnapshot';
import { makeLock } from './raceIntegrity';
import { pairedReport } from './candidateEvaluation';

const meta = { track: '船橋', distance: '1500', surface: 'ダート', raceDate: '2026-12-11' };
const horse = (umaban: number, over: any = {}) => ({
  id: String(umaban), umaban: String(umaban), name: '馬' + umaban, raceStatus: '',
  _base: 60 - umaban, _recentIndex: 60 - umaban, _trainingScore: null, _commentScore: null,
  _coreMissing: [], odds: String(umaban * 2), ninki: String(umaban),
  pastRunEvidence: [{ date: '2026-11-20', track: '船橋', surface: 'ダート', distance: 1500, fieldSize: 12, positions: [umaban, umaban, umaban, umaban] }],
  ...over,
});
const field = () => Array.from({ length: 8 }, (_, i) => horse(i + 1));

describe('シャドー候補（2026-12-11事前登録）', () => {
  it('4候補すべて順位が付き、本予想の◎は相手候補でも固定される', () => {
    const computed = field();
    const current = calculateMainRanking(computed, meta);
    const shadows = shadowRankings(computed, meta, current);
    for (const c of SHADOW_CANDIDATES) {
      const rows = shadows[c.key];
      expect(rows.filter(h => h._rank !== null).length).toBe(8);
      expect(new Set(rows.map(h => h._rank)).size).toBe(8);
    }
    const head = current.find(h => h._rank === 1);
    expect(shadows.ShadowPartnerForm0.find(h => h._rank === 1)?.id).toBe(head?.id);
  });

  it('市場比重を上げると人気馬が上がる', () => {
    const computed = [horse(1, { _base: 52, _recentIndex: 52, odds: '50.0' }), horse(2, { _base: 50, _recentIndex: 50, odds: '1.5' }), horse(3, { _base: 30, _recentIndex: 30, odds: '80.0' })];
    const current = calculateMainRanking(computed, meta);
    const shadows = shadowRankings(computed, meta, current);
    expect(shadows.ShadowMarket65.find(h => h.umaban === '2')?._rank).toBe(1);
  });

  it('makeLockにシャドー候補が版付きで保存され、本予想は不変', () => {
    const computed = field();
    const current = calculateMainRanking(computed, meta);
    const shadows = shadowRankings(computed, meta, current);
    const lock = makeLock(current, current, { ...meta, raceNo: '1', scheduledStart: '2026-12-11T15:00:00+09:00', sourceName: 'netkeiba' }, '2026-12-11T09:00:00+09:00', shadows);
    for (const c of SHADOW_CANDIDATES) {
      expect(lock.models[c.key].version).toBe(c.version);
      expect(lock.models[c.key].predictions.length).toBe(8);
    }
    expect(lock.models.current.length).toBe(8);
  });

  it('pairedReportで捕捉頭数が集計できる', () => {
    const computed = field();
    const current = calculateMainRanking(computed, meta);
    const shadows = shadowRankings(computed, meta, current);
    const lock = makeLock(current, current, { ...meta, raceNo: '1', scheduledStart: '2026-12-11T15:00:00+09:00', sourceName: 'netkeiba' }, '2026-12-11T09:00:00+09:00', shadows);
    const record = {
      status: 'completed', raceDate: '2026-12-11', track: '船橋', distance: '1500',
      scheduledStart: '2026-12-11T15:00:00+09:00', completedAt: '2026-12-11T15:10:00+09:00',
      resultOrder: '1-2-3',
      horses: current.map(h => ({ ...h, finish: ['1', '2', '3'].includes(h.umaban) ? h.umaban : '' })),
      predictionLock: lock,
    };
    const report = pairedReport([record], 'ShadowMarket65', 'shadow-market65-v1');
    expect(report.n).toBe(1);
    expect(report.cap5Current).toBeGreaterThanOrEqual(0);
    expect(report.cap5Candidate).toBeGreaterThanOrEqual(0);
  });
});

describe('オッズ上限値・人気重複の検出', () => {
  it('999.9は上限値として検出し、952.9は本物として通す', () => {
    expect(isCappedOdds('999.9')).toBe(true);
    expect(isCappedOdds(9999)).toBe(true);
    expect(isCappedOdds('952.9')).toBe(false);
    expect(cappedOddsValue('9999')).toBe(999.9);
    expect(cappedOddsValue('952.9')).toBe(952.9);
  });

  it('上限値と人気重複は警告に残り、完備扱いは維持される', () => {
    const snap = buildMarketSnapshot({
      rows: [
        { umaban: '1', name: 'A', odds: '2.0', ninki: '1' },
        { umaban: '2', name: 'B', odds: '5.0', ninki: '2' },
        { umaban: '3', name: 'C', odds: '999.9', ninki: '2' },
      ],
      capturedAt: '2026-12-11T09:00:00+09:00',
    });
    expect(snap.status).toBe('complete');
    expect(snap.counts.capped).toBe(1);
    expect(snap.issues.some(i => i.includes('上限値'))).toBe(true);
    expect(snap.issues.some(i => i.includes('人気の重複'))).toBe(true);
  });
});
