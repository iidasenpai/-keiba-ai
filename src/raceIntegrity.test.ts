import { describe, it, expect } from 'vitest';
import { displayPrediction, hasPredictionMarks } from './raceIntegrity';

const horse = (umaban: number, over: any = {}) => ({
  id: String(umaban), umaban: String(umaban), name: '馬' + umaban, raceStatus: '', ...over,
});

describe('保存時ロックの表示フォールバック', () => {
  it('印なしロック（旧版で保存した帯広等）は再計算表示に切り替える', () => {
    const lock = [horse(1, { _rank: null, _autoMark: '', _finalScore: null }), horse(2, { _rank: null, _autoMark: '', _finalScore: null })];
    const live = [horse(1, { _rank: 2, _autoMark: '○' }), horse(2, { _rank: 1, _autoMark: '◎' })];
    const out = displayPrediction(lock, live);
    expect(out.horses).toBe(live);
    expect(out.fromLock).toBe(false);
    expect(out.marklessLockFallback).toBe(true);
    // ロック自体は書き換えない
    expect(lock[0]._autoMark).toBe('');
  });

  it('印ありロックは従来どおりロック表示（平地の保存済み予想は不変）', () => {
    const lock = [horse(1, { _rank: 1, _autoMark: '◎' }), horse(2, { _rank: 2, _autoMark: '○' })];
    const live = [horse(1, { _rank: 2, _autoMark: '○' }), horse(2, { _rank: 1, _autoMark: '◎' })];
    const out = displayPrediction(lock, live);
    expect(out.horses).toBe(lock);
    expect(out.fromLock).toBe(true);
    expect(out.marklessLockFallback).toBe(false);
  });

  it('再計算でも印が付かない場合はロック表示のまま', () => {
    const lock = [horse(1, { _autoMark: '' })];
    const live = [horse(1, { _autoMark: '' })];
    const out = displayPrediction(lock, live);
    expect(out.horses).toBe(lock);
    expect(out.fromLock).toBe(true);
  });

  it('未保存（ロックなし）は再計算表示', () => {
    const live = [horse(1, { _autoMark: '◎' })];
    expect(displayPrediction(null, live).horses).toBe(live);
    expect(hasPredictionMarks(live)).toBe(true);
    expect(hasPredictionMarks([horse(1, { _autoMark: '◎', raceStatus: '取消' })])).toBe(false);
  });
});
