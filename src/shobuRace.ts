import { finite, verifiedBeforeStart } from './modelSafety';
import { cappedOddsValue } from './marketSnapshot';

// 地方版「勝負レース」表示（2026-12-11事前登録・表示のみ）。
// 条件: ◎のCombined勝率30%以上 ＋ ごま軸（v0.1ロックtop5[0]、朝ファイルの
// gomaAxis）と◎が一致。中央式（勝率20%＋期待値1.0以上）は地方では逆効果
// だったため移植しない（正式157R検証、nar-shobu-race-investigation-2026-12-11）。
// 印・順位・スコア・係数は一切変更しない。閾値30%は157Rで選んだ値で、
// 次の正式200R程度の再現確認までは検証中の表示として扱う。
export const SHOBU_VERSION = 'shobu-nar-v1';
export const SHOBU_WIN_RATE_THRESHOLD = 0.30;
export const SHOBU_RULE = '◎Combined勝率30%以上＋ごま軸（v0.1軸）一致。表示のみで印・順位は不変。閾値は正式157Rで選んだ値で、200R程度の再現確認中。';

// 朝ファイルの gomaAxis を正規化する。1〜18の整数（数値文字列可）以外は null。
// 軸が無い・不正な場合はバッジを出さないだけで、読み込み自体は止めない。
export function normalizeGomaAxis(value: any): number | null {
  const n = typeof value === 'string' && /^\d{1,2}$/.test(value.trim()) ? Number(value) : value;
  return Number.isInteger(n) && n >= 1 && n <= 18 ? n : null;
}

export type ShobuAssessment = {
  version: string;
  threshold: number;
  status: 'shobu' | 'not' | 'unavailable';
  reason: string | null;
  headUmaban: string | null;
  headProbability: number | null;
  gomaAxis: number | null;
  axisMatch: boolean | null;
};

// probabilities は predictionLock.probabilities（保存済み）または
// probabilityCandidates() のライブ計算結果。headUmaban は本予想◎の馬番。
export function assessShobu(probabilities: any, headUmaban: any, gomaAxis: any): ShobuAssessment {
  const axis = normalizeGomaAxis(gomaAxis);
  const head = headUmaban === null || headUmaban === undefined || String(headUmaban) === '' ? null : String(headUmaban);
  const base: ShobuAssessment = {
    version: SHOBU_VERSION, threshold: SHOBU_WIN_RATE_THRESHOLD,
    status: 'unavailable', reason: null,
    headUmaban: head, headProbability: null, gomaAxis: axis, axisMatch: null,
  };
  if (axis === null) return { ...base, reason: 'ごま軸が未入力のため判定しません' };
  if (head === null) return { ...base, reason: '◎が決まっていないため判定しません' };
  const combined = probabilities?.models?.Combined;
  if (!combined || combined.status !== 'ready' || !Array.isArray(combined.predictions)) {
    return { ...base, axisMatch: Number(head) === axis, reason: 'オッズ未完備で市場混合が無効のため判定しません' };
  }
  const row = combined.predictions.find((h: any) => String(h.umaban) === head);
  const p = finite(row?.probability);
  if (p === null) return { ...base, reason: '◎のCombined勝率がありません' };
  const axisMatch = Number(head) === axis;
  const shobu = p >= SHOBU_WIN_RATE_THRESHOLD && axisMatch;
  return {
    ...base, status: shobu ? 'shobu' : 'not', headProbability: p, axisMatch,
    reason: shobu ? null
      : !axisMatch ? `ごま軸${axis}番と◎${head}番が不一致`
      : `◎Combined勝率${(p * 100).toFixed(1)}%が30%未満`,
  };
}

// 予想保存時に predictionLock へ残す記録。軸が無いレースは記録自体を作らない
// （過去レース・軸なしファイルに後付けしない）。軸があって判定不可のレースは
// unavailable として残し、集計の分母からは除く。
export function shobuRecord(probabilities: any, headUmaban: any, gomaAxis: any): (ShobuAssessment & { rule: string }) | null {
  if (normalizeGomaAxis(gomaAxis) === null) return null;
  return { ...assessShobu(probabilities, headUmaban, gomaAxis), rule: SHOBU_RULE };
}

// 保存済みレースのバッジ判定。保存時の記録があればそれを使い、無ければ
// 保存済み材料（probabilities・gomaAxis）からだけ判定する（再計算はしない）。
export function shobuFromLock(lock: any): ShobuAssessment {
  const saved = lock?.shobu;
  if (saved && saved.version === SHOBU_VERSION) return saved;
  const head = lock?.models?.current?.[0]?.umaban
    ?? (lock?.horses || []).find((h: any) => finite(h._rank) === 1)?.umaban;
  return assessShobu(lock?.probabilities, head, lock?.gomaAxis);
}

// 勝負レースの事後集計（200R再現確認用）。保存時に記録された判定だけを使い、
// 結果後に条件を組み替えない。回収率は保存オッズ（朝スナップショット）基準の参考値。
export function shobuReport(records: any[]) {
  const blank = () => ({ n: 0, win: 0, place: 0, returnSum: 0, oddsN: 0 });
  const shobu = blank(), other = blank();
  let unavailable = 0;
  for (const r of records || []) {
    if (r.status !== 'completed' || r.evaluationExcluded || !verifiedBeforeStart(r)) continue;
    const saved = r.predictionLock?.shobu;
    if (!saved || saved.version !== SHOBU_VERSION) continue;
    if (saved.status === 'unavailable') { unavailable++; continue; }
    const head = (r.horses || []).find((h: any) => String(h.umaban) === String(saved.headUmaban));
    const finish = finite(head?.finish);
    if (!head || finish === null) continue;
    const t = saved.status === 'shobu' ? shobu : other;
    t.n++;
    if (finish === 1) t.win++;
    if (finish >= 1 && finish <= 3) t.place++;
    const oddsRow = (r.predictionLock?.marketSnapshot?.rows || []).find((h: any) => String(h.umaban) === String(saved.headUmaban));
    const odds = cappedOddsValue(oddsRow?.odds);
    if (odds !== null && odds >= 1) { t.oddsN++; if (finish === 1) t.returnSum += odds; }
  }
  return { version: SHOBU_VERSION, threshold: SHOBU_WIN_RATE_THRESHOLD, shobu, other, unavailable };
}
