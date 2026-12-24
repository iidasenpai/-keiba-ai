// 一括読み込み時の保存タイミング（2026-12-11 速度改善・案1）。
//
// 従来は1レース保存するたびに、保存済み予想の全件アーカイブ
// （2,000レース超・生で約300MB）を圧縮し直して書き直していた。
// 47レースなら全件再圧縮が47回走り、読み込みが十数分級になっていた。
//
// ここでは「計算は今まで通り1レースずつ、保存（全件アーカイブ書き込み）
// だけを数レースごとにまとめる」ための判定だけを切り出す。
// 予想計算・印・シャドー記録には一切触れない。
//
// 分割保存の間隔：途中で画面を閉じたり落ちたりしても、未保存は
// 最大でこのレース数未満に収まる（再読み込みで続きを保存できる）。
// 全件アーカイブは生で数百MB級で、1回の再圧縮・書き込みがiPhone Safariの
// メモリ圧迫の主因になるため、2026-12-25に8→16へ広げた。
// 47レースなら書き込みは3回（16/32/47レース目）で済む。
export const BATCH_FLUSH_EVERY = 16;

export type BatchFlushState = { sinceFlush: number };

// 1レース処理した後の保存判定。
// success: そのレースの予想保存（メモリ上）が成功したか
// isLast: バッチの最終レースか
// cancelled: ユーザーが中止を選んだか
// 戻り値 flush=true のとき、呼び出し側は全件アーカイブを実際に書き込む。
export function advanceBatchFlush(
  state: BatchFlushState,
  step: { success: boolean; isLast: boolean; cancelled: boolean },
): { state: BatchFlushState; flush: boolean } {
  const sinceFlush = state.sinceFlush + (step.success ? 1 : 0);
  const flush = sinceFlush > 0 && (sinceFlush >= BATCH_FLUSH_EVERY || step.isLast || step.cancelled);
  return { state: { sinceFlush: flush ? 0 : sinceFlush }, flush };
}

// バッチ全体で全件アーカイブ書き込みが何回走るか（検証・計測用）。
// 全レース成功した場合の回数を返す。
export function batchArchiveWriteCount(totalRaces: number): number {
  let state: BatchFlushState = { sinceFlush: 0 };
  let writes = 0;
  for (let i = 0; i < totalRaces; i += 1) {
    const step = advanceBatchFlush(state, { success: true, isLast: i === totalRaces - 1, cancelled: false });
    state = step.state;
    if (step.flush) writes += 1;
  }
  return writes;
}
