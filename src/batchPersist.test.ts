import { describe, it, expect } from 'vitest';
import { BATCH_FLUSH_EVERY, advanceBatchFlush, batchArchiveWriteCount } from './batchPersist';

describe('一括読み込みの分割保存（2026-12-11 案1）', () => {
  it('47レースでは全件アーカイブ書き込みが47回から3回になる', () => {
    expect(batchArchiveWriteCount(47)).toBe(3);
    expect(batchArchiveWriteCount(17)).toBe(2);
    expect(batchArchiveWriteCount(16)).toBe(1);
    expect(batchArchiveWriteCount(12)).toBe(1);
    expect(batchArchiveWriteCount(1)).toBe(1);
    expect(batchArchiveWriteCount(0)).toBe(0);
  });

  it('間隔に達するまでは書き込まず、最終レースと中止では必ず書き込む', () => {
    let state = { sinceFlush: 0 };
    for (let i = 0; i < BATCH_FLUSH_EVERY - 1; i += 1) {
      const step = advanceBatchFlush(state, { success: true, isLast: false, cancelled: false });
      expect(step.flush).toBe(false);
      state = step.state;
    }
    const atInterval = advanceBatchFlush(state, { success: true, isLast: false, cancelled: false });
    expect(atInterval.flush).toBe(true);
    expect(atInterval.state.sinceFlush).toBe(0);

    const last = advanceBatchFlush({ sinceFlush: 2 }, { success: true, isLast: true, cancelled: false });
    expect(last.flush).toBe(true);

    const cancelled = advanceBatchFlush({ sinceFlush: 2 }, { success: false, isLast: false, cancelled: true });
    expect(cancelled.flush).toBe(true);
  });

  it('未保存が無いときは書き込まない（失敗だけのバッチで無駄な全件書き込みをしない）', () => {
    const step = advanceBatchFlush({ sinceFlush: 0 }, { success: false, isLast: true, cancelled: false });
    expect(step.flush).toBe(false);
  });
});
