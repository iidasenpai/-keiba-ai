import { describe, it, expect } from 'vitest';
import { parseJournalIndex, planJournalWrites, mergeJournalRecords } from './batchJournal';

describe('一括保存ジャーナル（2026-12-25 保存再開対応）', () => {
  it('索引の読み取りは壊れた値でも空になる', () => {
    expect(parseJournalIndex('["a","b"]')).toEqual(['a', 'b']);
    expect(parseJournalIndex(null)).toEqual([]);
    expect(parseJournalIndex('not json')).toEqual([]);
    expect(parseJournalIndex('{"a":1}')).toEqual([]);
    expect(parseJournalIndex('[1,"a",""]')).toEqual(['a']);
  });

  it('新規・変更レースだけを書き、ジャーナル済みは書き直さない', () => {
    const old1 = { id: '1' };
    const old2 = { id: '2' };
    const next1 = { id: '3' };
    const changed2 = { id: '2' };
    const journaled = new Map<string, any>();
    expect(planJournalWrites([old1, old2], [next1, old1, old2], journaled)).toEqual([next1]);
    expect(planJournalWrites([old1, old2], [changed2, old1], journaled)).toEqual([changed2]);
    journaled.set('3', next1);
    expect(planJournalWrites([old1], [next1, old1], journaled)).toEqual([]);
  });

  it('落ちて消えたレースを復元し、新しい順に並べる', () => {
    const archive = [{ id: 'a', updatedAt: '2026-12-25T00:00:00Z' }];
    const journal = [
      { id: 'b', updatedAt: '2026-12-25T01:00:00Z' },
      { id: 'c', updatedAt: '2026-12-25T02:00:00Z' },
    ];
    const merged = mergeJournalRecords(archive, journal);
    expect(merged.restored).toBe(2);
    expect(merged.records.map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('アーカイブ側が新しい同じIDは古いジャーナルで上書きしない', () => {
    const archive = [{ id: 'a', updatedAt: '2026-12-25T03:00:00Z', status: 'completed' }];
    const journal = [{ id: 'a', updatedAt: '2026-12-25T01:00:00Z', status: 'pending' }];
    const merged = mergeJournalRecords(archive, journal);
    expect(merged.restored).toBe(0);
    expect(merged.records[0].status).toBe('completed');
  });

  it('ジャーナル側が新しい同じIDは差し替える（更新保存の途中落ち）', () => {
    const archive = [{ id: 'a', updatedAt: '2026-12-25T01:00:00Z' }, { id: 'b', updatedAt: '2026-12-25T01:00:00Z' }];
    const journal = [{ id: 'a', updatedAt: '2026-12-25T02:00:00Z' }];
    const merged = mergeJournalRecords(archive, journal);
    expect(merged.restored).toBe(1);
    expect(merged.records.map((r) => r.id)).toEqual(['a', 'b']);
    expect(merged.records[0].updatedAt).toBe('2026-12-25T02:00:00Z');
  });
});
