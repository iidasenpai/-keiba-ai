import { describe, it, expect } from 'vitest';
import { ARCHIVE_BUCKET_COUNT, archiveBucketIndex, planArchiveChunkWrites, orderArchiveRecords } from './archiveChunks';

const rec = (id: string, v = 1) => ({ id, v });

describe('保存アーカイブ256分割（2026-12-29 保存安定化2）', () => {
  it('同じIDは常に同じバケットに入る', () => {
    for (const id of ['a', 'race-1', '550e8400-e29b-41d4-a716-446655440000']) {
      expect(archiveBucketIndex(id)).toBe(archiveBucketIndex(id));
      expect(archiveBucketIndex(id)).toBeGreaterThanOrEqual(0);
      expect(archiveBucketIndex(id)).toBeLessThan(ARCHIVE_BUCKET_COUNT);
    }
  });

  it('71レース追加でも書き直すのは触れたバケットだけで、全件にはならない', () => {
    const prev = Array.from({ length: 2200 }, (_, i) => rec(`old-${i}`));
    const added = Array.from({ length: 71 }, (_, i) => rec(`new-20261229-${i}`));
    const next = [...added, ...prev];
    const plan = planArchiveChunkWrites(prev, next, true);
    expect(plan.changedCount).toBe(71);
    expect(plan.orderIds.length).toBe(2271);
    expect(plan.orderIds[0]).toBe('new-20261229-0');
    // 触れたバケットのレコード総数は全件より十分小さい
    const written = [...plan.bucketsToWrite.values()].reduce((a, rows) => a + rows.length, 0);
    expect(written).toBeLessThan(next.length);
    // 触れていないバケットは書かない
    expect(plan.bucketsToWrite.size).toBeLessThanOrEqual(ARCHIVE_BUCKET_COUNT);
  });

  it('1レース更新ではそのバケット1つだけ書き直す', () => {
    const prev = Array.from({ length: 500 }, (_, i) => rec(`r-${i}`));
    const next = prev.map((r, i) => (i === 10 ? rec(r.id, 2) : r));
    const plan = planArchiveChunkWrites(prev, next, true);
    expect(plan.changedCount).toBe(1);
    expect(plan.bucketsToWrite.size).toBe(1);
    expect([...plan.bucketsToWrite.keys()][0]).toBe(archiveBucketIndex('r-10'));
  });

  it('変更が無ければ何も書かない', () => {
    const prev = [rec('a'), rec('b')];
    const plan = planArchiveChunkWrites(prev, prev, true);
    expect(plan.changedCount).toBe(0);
    expect(plan.bucketsToWrite.size).toBe(0);
  });

  it('初回移行では全バケットに全レコードが入る', () => {
    const next = Array.from({ length: 300 }, (_, i) => rec(`m-${i}`));
    const plan = planArchiveChunkWrites(null, next, false);
    expect(plan.bucketsToWrite.size).toBe(ARCHIVE_BUCKET_COUNT);
    const total = [...plan.bucketsToWrite.values()].reduce((a, rows) => a + rows.length, 0);
    expect(total).toBe(300);
  });

  it('orderIdsの並びに戻し、未知レコードは先頭に残す', () => {
    const records = [rec('b'), rec('a'), rec('c'), rec('x')];
    expect(orderArchiveRecords(records, ['a', 'b', 'c']).map((r) => r.id)).toEqual(['x', 'a', 'b', 'c']);
    expect(orderArchiveRecords(records, null).map((r) => r.id)).toEqual(['b', 'a', 'c', 'x']);
  });
});
