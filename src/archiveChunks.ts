// 保存安定化2（2026-12-29）: 保存レースアーカイブの256分割。
//
// 背景: 従来は保存のたびに全件（2,000レース超・生で数百MB級）を
// gzip圧縮＋base64化して1つの文字列で書き直していた。71レース一括保存では
// 16レースごとの途中flushも含め最大5回この全件再圧縮が走り、
// iPhone Safariのメモリ上限でタブが何度も落ちていた。
//
// ここではレースIDのハッシュで256バケットに分け、変更があったバケットだけを
// 1つずつ順番に圧縮・書き込みする。ピークメモリは全件の約1/256になる。
// 並び順は snapshot 側の orderIds で保持し、保存済み予想の中身・印・
// 集計には一切触れない。旧アーカイブ（nar-saved-races）は消さずに残す。
export const ARCHIVE_BUCKET_COUNT = 256;
export const archiveBucketKey = (bucket: number) => `nar-saved-races-bucket-v1:${bucket}`;

// IDから決定的にバケットを決める（同じレースは常に同じバケット）。
export function archiveBucketIndex(id: string): number {
  let hash = 2166136261;
  const text = String(id || '');
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return (hash >>> 0) % ARCHIVE_BUCKET_COUNT;
}

export type ArchiveChunkPlan = {
  // 書き直す必要があるバケット番号 → そのバケットの全レコード
  bucketsToWrite: Map<number, any[]>;
  orderIds: string[];
  changedCount: number;
};

// prev（前回書き込み済み）→ next の差分から、書き直すバケットだけを決める。
// レコードは更新時に新しいオブジェクトへ差し替わるため同一性で判定する。
// migrated=false（初回移行）のときは全バケットを書く。
export function planArchiveChunkWrites(prev: any[] | null, next: any[], migrated: boolean): ArchiveChunkPlan {
  const orderIds = next.map((r) => r.id);
  const bucketsToWrite = new Map<number, any[]>();
  if (!migrated || !prev) {
    for (let b = 0; b < ARCHIVE_BUCKET_COUNT; b += 1) bucketsToWrite.set(b, []);
    for (const r of next) bucketsToWrite.get(archiveBucketIndex(r.id))!.push(r);
    return { bucketsToWrite, orderIds, changedCount: next.length };
  }
  const prevById = new Map(prev.map((r) => [r.id, r]));
  const nextIds = new Set(orderIds);
  const touched = new Set<number>();
  let changedCount = 0;
  for (const r of next) {
    if (prevById.get(r.id) !== r) { touched.add(archiveBucketIndex(r.id)); changedCount += 1; }
  }
  for (const r of prev) {
    if (!nextIds.has(r.id)) { touched.add(archiveBucketIndex(r.id)); changedCount += 1; }
  }
  if (touched.size) {
    for (const b of touched) bucketsToWrite.set(b, []);
    for (const r of next) {
      const bucket = archiveBucketIndex(r.id);
      if (touched.has(bucket)) bucketsToWrite.get(bucket)!.push(r);
    }
  }
  return { bucketsToWrite, orderIds, changedCount };
}

// バケットから読み戻したレコード群を orderIds の並びに戻す。
// orderIds に無いレコード（書き込み途中で落ちた新規分）は先頭に残す
// （保存途中のレースを失わないため。ジャーナル復元と同じ考え方）。
export function orderArchiveRecords(records: any[], orderIds: string[] | null | undefined): any[] {
  if (!orderIds || !orderIds.length) return records;
  const byId = new Map(records.map((r) => [r.id, r]));
  const ordered: any[] = [];
  const seen = new Set<string>();
  for (const id of orderIds) {
    const record = byId.get(id);
    if (record && !seen.has(id)) { ordered.push(record); seen.add(id); }
  }
  const extras = records.filter((r) => r && r.id && !seen.has(r.id));
  return [...extras, ...ordered];
}
