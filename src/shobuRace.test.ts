import { describe, expect, it } from 'vitest';
import { assessShobu, normalizeGomaAxis, shobuFromLock, shobuRecord, shobuReport, SHOBU_VERSION } from './shobuRace';

const probs = (headP: number, status = 'ready') => ({
  models: {
    Combined: {
      status,
      predictions: status === 'ready'
        ? [{ umaban: '5', name: 'A', probability: headP }, { umaban: '7', name: 'B', probability: 1 - headP }]
        : [],
    },
  },
});

describe('normalizeGomaAxis', () => {
  it('accepts integers and numeric strings in 1..18', () => {
    expect(normalizeGomaAxis(5)).toBe(5);
    expect(normalizeGomaAxis('12')).toBe(12);
  });
  it('rejects missing or malformed values', () => {
    for (const v of [undefined, null, '', 0, 19, 5.5, 'x', {}]) expect(normalizeGomaAxis(v)).toBeNull();
  });
});

describe('assessShobu', () => {
  it('flags shobu only when win rate >= 30% and axis matches the head', () => {
    expect(assessShobu(probs(0.35), '5', 5).status).toBe('shobu');
    expect(assessShobu(probs(0.30), 5, '5').status).toBe('shobu');
    expect(assessShobu(probs(0.299), '5', 5).status).toBe('not');
    expect(assessShobu(probs(0.60), '5', 7).status).toBe('not');
  });
  it('is unavailable without an axis or without Combined probabilities', () => {
    expect(assessShobu(probs(0.60), '5', null).status).toBe('unavailable');
    expect(assessShobu(probs(0.60, 'unavailable'), '5', 5).status).toBe('unavailable');
    expect(assessShobu(null, '5', 5).status).toBe('unavailable');
    expect(assessShobu(probs(0.60), null, 5).status).toBe('unavailable');
  });
  it('reports the grounds (probability and match)', () => {
    const a = assessShobu(probs(0.423), '5', 5);
    expect(a.headProbability).toBeCloseTo(0.423);
    expect(a.axisMatch).toBe(true);
    expect(assessShobu(probs(0.423), '5', 7).axisMatch).toBe(false);
  });
});

describe('shobuRecord / shobuFromLock', () => {
  it('records nothing when the axis is absent (no retroactive badge)', () => {
    expect(shobuRecord(probs(0.6), '5', null)).toBeNull();
    expect(shobuFromLock({ probabilities: probs(0.6), models: { current: [{ umaban: '5' }] } }).status).toBe('unavailable');
  });
  it('prefers the saved record and otherwise judges from saved material only', () => {
    const lock = { gomaAxis: 5, probabilities: probs(0.35), models: { current: [{ umaban: '5' }] } };
    expect(shobuFromLock(lock).status).toBe('shobu');
    const saved = { ...lock, shobu: { version: SHOBU_VERSION, status: 'not', headUmaban: '5', headProbability: 0.35, gomaAxis: 5, axisMatch: true, threshold: 0.3, reason: null } };
    expect(shobuFromLock(saved).status).toBe('not');
  });
});

describe('shobuReport', () => {
  const record = (status: string, finish: number, odds = '2.5') => ({
    status: 'completed',
    raceDate: '2026-12-12',
    scheduledStart: '2026-12-12T15:00:00+09:00',
    horses: [{ umaban: '5', name: 'A', finish }, { umaban: '7', name: 'B', finish: finish === 1 ? 2 : 1 }],
    predictionLock: {
      lockedAt: '2026-12-12T09:50:00+09:00',
      shobu: { version: SHOBU_VERSION, status, headUmaban: '5' },
      marketSnapshot: { rows: [{ umaban: '5', odds }] },
    },
  });
  it('tallies shobu vs other from saved records only', () => {
    const r = shobuReport([record('shobu', 1), record('shobu', 3), record('not', 2), record('unavailable', 1)]);
    expect(r.shobu).toMatchObject({ n: 2, win: 1, place: 2 });
    expect(r.shobu.returnSum).toBeCloseTo(2.5);
    expect(r.other).toMatchObject({ n: 1, win: 0, place: 1 });
    expect(r.unavailable).toBe(1);
  });
  it('ignores records without a shobu record or not completed', () => {
    const noRecord = { ...record('shobu', 1), predictionLock: { lockedAt: '2026-12-12T09:50:00+09:00' } };
    const pending = { ...record('shobu', 1), status: 'pending' };
    const r = shobuReport([noRecord, pending]);
    expect(r.shobu.n).toBe(0);
    expect(r.other.n).toBe(0);
  });
});
