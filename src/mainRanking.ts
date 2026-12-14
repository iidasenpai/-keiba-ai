import { finite, nonStarter, fieldProbabilities } from './modelSafety';
import { cappedOddsValue } from './marketSnapshot';

// 本予想の主計算（v12.9）: 2026-12-07〜12-10 正式157Rの前半/後半検証
// （app-improvement-investigation-2026-12-10）で両半とも改善した5項目を統合。
//  1. 市場確率混合: モデル確率（温度16）と市場確率を50:50で幾何混合。
//     オッズが全出走馬分そろわないレースでは混合せずモデル順位にフォールバック。
//  2. フォーム混合: 過去走の最終通過順パーセンタイル（v0.1式）との順位百分位50:50。
//  3. 近走比重 α0.85: コア点 = 基礎点×0.15 + 近走指数×0.85。
//  4. 指数なし馬の救済: 未知ラベルを維持したまま中央値配置（市場混合時は市場で動く）。
//  5. 調教・コメント小幅復活: 旧補正スタックの換算をコア点へ加点。
// 保存済み予想は書き換えない。今後の計算にだけ効く。

export const MAIN_RANKING_VERSION = 'main-ranking-v12.9';
export const RECENT_ALPHA = 0.85;
export const MARKET_TEMPERATURE = 16;
export const MARKET_WEIGHT = 0.5;

const clamp = (x: number, l: number, u: number) => Math.max(l, Math.min(u, x));

// 過去走フォーム点（0〜100）。最終通過順を着順パーセンタイルへ変換し、
// 距離類似度・近さ（半減期90日）・他場0.72・頭数証拠で重み付け、中立50へ縮小。
// 材料が無い馬は null（中立値で埋めない）。
// シャドー候補用の差し替え項目。未指定は本予想（v12.9）の値。
export interface MainRankingOptions {
  recentAlpha?: number;      // 近走比重（本予想0.85）
  marketWeight?: number;     // 市場比重（本予想0.5）
  formWeight?: number;       // フォーム混合比重（本予想0.5）
  formHalfLifeDays?: number; // フォーム近さの半減期（本予想90日）
  missingPenalty?: number;   // 欠損成分1つあたりの減点（本予想0）
}

export function formScore(horse: any, meta: any, fieldSize: number, halfLifeDays = 90): number | null {
  const runs = Array.isArray(horse?.pastRunEvidence) && horse.pastRunEvidence.length
    ? horse.pastRunEvidence
    : Array.isArray(horse?.recentPositions) ? horse.recentPositions : [];
  const surface = meta?.surface || 'ダート';
  const targetDistance = Number(meta?.distance) || 0;
  const raceDay = Date.parse(String(meta?.raceDate || '') + 'T00:00:00+09:00');
  let sum = 0, support = 0, used = 0;
  for (const r of runs.slice(0, 5)) {
    if (r?.surface && r.surface !== surface) continue;
    const positions = (Array.isArray(r?.positions) ? r.positions : []).filter((x: any) => finite(x) !== null && Number(x) > 0);
    if (!positions.length) continue;
    const pos = Number(positions[positions.length - 1]);
    const n = Number(r?.fieldSize);
    if (!(pos >= 1 && pos <= n && n >= 2)) continue;
    const dist = Number(r?.distance);
    if (!(dist > 0 && targetDistance > 0)) continue;
    let recency = 1;
    if (r?.date && Number.isFinite(raceDay)) {
      const age = (raceDay - Date.parse(String(r.date) + 'T00:00:00+09:00')) / 86400000;
      if (!(age > 0 && age <= 365)) continue;
      recency = Math.exp(-Math.LN2 * age / halfLifeDays);
    }
    const signal = (n - pos + 0.5) / n;
    const similarity = Math.exp(-Math.abs(Math.log(dist / targetDistance)) * 5);
    const course = r?.track === meta?.track ? 1 : 0.72;
    const w = similarity * recency * course * Math.min(1, n / Math.max(1, fieldSize));
    sum += signal * w; support += w; used++;
  }
  if (!used) return null;
  return (0.5 + sum) / (1 + support) * 100;
}

export function coreScore(horse: any, options: MainRankingOptions = {}): number | null {
  const base = finite(horse?._base), recent = finite(horse?._recentIndex);
  if (nonStarter(horse) || base === null || recent === null) return null;
  const alpha = options.recentAlpha ?? RECENT_ALPHA;
  const training = finite(horse?._trainingScore);
  const comment = finite(horse?._commentScore);
  // 欠損成分は基礎点の欠損（_coreMissing: best/avg5/dist/course）と調教・コメント。
  const missingCount = (Array.isArray(horse?._coreMissing) ? horse._coreMissing.length : 0)
    + (training === null ? 1 : 0) + (comment === null ? 1 : 0);
  return (1 - alpha) * base + alpha * recent
    + (training === null ? 0 : clamp((training - 70) / 7, -2.8, 3.2))
    + (comment === null ? 0 : clamp((comment - 55) / 10, -2.2, 2.8))
    - (options.missingPenalty ?? 0) * missingCount;
}

const percentileRanks = (rows: any[], key: (h: any) => number | null) => {
  const sorted = rows.filter(h => key(h) !== null)
    .slice().sort((a, b) => key(b)! - key(a)! || Number(a.umaban) - Number(b.umaban));
  const map = new Map<string, number>();
  sorted.forEach((h, i) => map.set(String(h.id), sorted.length > 1 ? 1 - i / (sorted.length - 1) : 1));
  return map;
};

export function calculateMainRanking(computed: any[], meta: any, options: MainRankingOptions = {}) {
  const active = computed.filter((h: any) => !nonStarter(h));
  const fieldN = active.length;
  const marks = fieldN >= 13 ? ['◎', '○', '▲', '△', '△', '☆', '☆', '☆'] : ['◎', '○', '▲', '△', '△', '☆'];
  const enriched = computed.map((h: any) => ({
    ...h,
    _coreScore: coreScore(h, options),
    _formScore: nonStarter(h) ? null : formScore(h, meta, fieldN, options.formHalfLifeDays ?? 90),
  }));
  const cores = enriched.map((h: any) => h._coreScore).filter((v: any): v is number => v !== null)
    .slice().sort((a: number, b: number) => b - a);
  const medianCore = !cores.length ? null
    : cores.length % 2 ? cores[(cores.length - 1) / 2]
    : (cores[cores.length / 2 - 1] + cores[cores.length / 2]) / 2;
  // フォーム混合: コア順位百分位とフォーム順位百分位を50:50。
  // 混合順位へコア点の分布を分位点対応で割り当て、温度16の尺度を保つ。
  const corePct = percentileRanks(enriched.filter((h: any) => !nonStarter(h)), (h: any) => h._coreScore);
  const formPct = percentileRanks(enriched.filter((h: any) => !nonStarter(h)), (h: any) => h._formScore);
  const mixedOrder = enriched
    .filter((h: any) => corePct.has(String(h.id)))
    .map((h: any) => {
      const c = corePct.get(String(h.id))!;
      const f = formPct.get(String(h.id));
      const fw = options.formWeight ?? 0.5;
      return { id: String(h.id), umaban: h.umaban, mixed: f === undefined ? c : (1 - fw) * c + fw * f };
    })
    .sort((a: any, b: any) => b.mixed - a.mixed || Number(a.umaban) - Number(b.umaban));
  const modelPoints = new Map<string, number>();
  mixedOrder.forEach((row: any, i: number) => modelPoints.set(row.id, cores[Math.min(i, cores.length - 1)]));
  // フォームのみ順位（2026-12-14追加）: 指数コアを持つ馬が1頭もいないレース
  // （帯広ばんえい等、タイム指数が提供されない開催）では、過去走フォーム点
  // そのものをモデル点として順位・印・勝率を付ける。フォーム材料が無い馬は
  // 中央値配置（指数なし救済と同じ考え方）。指数ありレースの計算は不変。
  const formValues = enriched.filter((h: any) => !nonStarter(h))
    .map((h: any) => h._formScore).filter((v: any): v is number => v !== null)
    .slice().sort((a: number, b: number) => b - a);
  const formOnly = !cores.length && formValues.length > 0;
  const medianForm = !formValues.length ? null
    : formValues.length % 2 ? formValues[(formValues.length - 1) / 2]
    : (formValues[formValues.length / 2 - 1] + formValues[formValues.length / 2]) / 2;
  if (formOnly) {
    for (const h of enriched) {
      if (nonStarter(h)) continue;
      modelPoints.set(String(h.id), h._formScore ?? medianForm!);
    }
  }
  // 市場混合はオッズが全出走馬分そろった場合のみ。欠けたらモデル順位のまま。
  // 表示上限値（999.9等）は999.9でキャップして使う（marketSnapshot参照）。
  const oddsOf = (h: any) => cappedOddsValue(h?.odds);
  const marketReady = fieldN >= 2 && active.every((h: any) => oddsOf(h) !== null);
  const medianLogOdds = marketReady
    ? active.map((h: any) => Math.log(oddsOf(h)!)).sort((a: number, b: number) => a - b)[Math.floor(fieldN / 2)]
    : 0;
  const scored = enriched.map((h: any) => {
    if (nonStarter(h) || (medianCore === null && !formOnly)) {
      return { ...h, _modelScore: null, _blendScore: null, _winScore: null, _selectionScore: null, _placeScore: null, _marketMixed: false, _formOnlyRanking: false };
    }
    // 指数なし馬は中央値配置で救済（未知ラベルは維持）。
    const model = modelPoints.get(String(h.id)) ?? medianCore!;
    const odds = oddsOf(h);
    const mw = options.marketWeight ?? MARKET_WEIGHT;
    const final = marketReady && odds !== null
      ? model - (MARKET_TEMPERATURE * mw / (1 - mw)) * (Math.log(odds) - medianLogOdds)
      : model;
    return {
      ...h, _modelScore: model, _blendScore: final, _winScore: final,
      _selectionScore: final, _placeScore: final, _marketMixed: marketReady,
      _formOnlyRanking: formOnly,
    };
  });
  const sorted = scored.filter((h: any) => h._blendScore !== null)
    .slice().sort((a: any, b: any) => b._blendScore - a._blendScore || Number(a.umaban) - Number(b.umaban));
  const rankMap = new Map<string, number>(sorted.map((h: any, i: number) => [String(h.id), i]));
  const fieldRates = fieldProbabilities(scored);
  return scored.map((h: any) => {
    const idx = rankMap.get(String(h.id));
    const reference = fieldRates.get(String(h.id));
    return {
      ...h, _rawScore: h._coreScore, _headAdj: 0, _marketAnchorAdj: 0, _winAdj: 0, _placeAdj: 0, _himoAdj: 0,
      _preHimoRank: idx !== undefined ? idx + 1 : null, _rankWinRate: null, _rankPlaceRate: null,
      _winRate: reference?.win ?? 0, _placeRate: reference?.place ?? 0,
      _probabilityLabel: '未校正のモデル参考率',
      _unknownAbility: h._coreScore === null && !nonStarter(h),
      _finalScore: h._blendScore, _rank: idx !== undefined ? idx + 1 : null,
      _autoMark: idx !== undefined && idx < marks.length ? marks[idx] : '',
    };
  });
}
