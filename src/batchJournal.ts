// 一括保存の途中経過ジャーナル（2026-12-25 保存再開対応）。
//
// 背景: 一括保存は全件アーカイブ（数百MB級）の再圧縮・書き込みを
// 16レースごとにまとめるため、その途中でタブが落ちると最大15レース分が
// 消えていた（2026-12-25: 浦和12→金沢12→大井11→名古屋12の順で保存し、
// 32レース目＝大井8Rまでしか残らず、大井9〜11Rと名古屋全12Rが欠落）。
//
// ここでは「計算済みレースを1件ずつ小さく書き留める」ための判定だけを
// 切り出す。全件アーカイブ書き込みが成功したらジャーナルは消す。
// 起動時にジャーナルが残っていれば、アーカイブに無い／アーカイブより
// 新しいレースだけを復元する。予想計算・印・保存形式には触れない。
export const JOURNAL_INDEX_KEY = 'nar-batch-journal-v1-index';
export const journalKey = (id: string) => `nar-batch-journal-v1:${id}`;

export function parseJournalIndex(text: string | null | undefined): string[] {
  try {
    const value = JSON.parse(text || '[]');
    return Array.isArray(value) ? value.filter((x) => typeof x === 'string' && x) : [];
  } catch {
    return [];
  }
}

// 今回の遅延保存でジャーナルへ書くべきレース。
// prev と同一オブジェクトのままのレースと、既に同じオブジェクトを
// ジャーナル済みのレースは書かない（1レースにつき原則1回だけ書く）。
export function planJournalWrites(prev: any[], next: any[], journaled: Map<string, any>): any[] {
  const prevById = new Map(prev.map((r) => [r?.id, r]));
  return next.filter((r) => r && r.id && prevById.get(r.id) !== r && journaled.get(r.id) !== r);
}

// 起動時の復元: ジャーナルのレースをアーカイブへ重ねる。
// - アーカイブに無いレースは復元する（落ちて消えた分）
// - 同じIDがアーカイブにもある場合は、updatedAt が新しい方だけを残す
//   （全件書き込み成功後にジャーナル消去だけ失敗しても、古い版で
//   上書きしないため）
// 戻り値の先頭側が新しい順（savedRaces の並びに合わせる）。
export function mergeJournalRecords(archive: any[], journal: any[]): { records: any[]; restored: number } {
  const archiveById = new Map(archive.map((r) => [r?.id, r]));
  const seen = new Set<string>();
  const head: any[] = [];
  for (let i = journal.length - 1; i >= 0; i -= 1) {
    const record = journal[i];
    if (!record || !record.id || seen.has(record.id)) continue;
    seen.add(record.id);
    const existing = archiveById.get(record.id);
    if (existing && String(existing.updatedAt || '') >= String(record.updatedAt || '')) continue;
    head.push(record);
  }
  const headIds = new Set(head.map((r) => r.id));
  return { records: [...head, ...archive.filter((r) => !headIds.has(r.id))], restored: head.length };
}
