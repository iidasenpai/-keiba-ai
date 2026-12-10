import { calculateMainRanking } from './mainRanking';
import { finite, nonStarter } from './modelSafety';

// シャドー候補（2026-12-11事前登録）: round2検証（正式157R前半/後半）で残った
// 小さい候補を、予想保存時に本予想とは別に記録し、結果後に同じレース同士で
// 比較する。本予想の順位・印には一切影響しない。判定目安は正式200〜400R。
// 主要指標は上位5捕捉頭数、副指標は◎勝・◎圏内・上位5全捕捉。
// 騎手成績・evidence・休み明けの小加点とML25%ブレンドは、係数が検証レポートで
// 特定されておらず（MLは学習83Rで未成熟）今回の事前登録には含めない。
export const SHADOW_CANDIDATES = [
  {
    key: 'ShadowPartnerForm0', version: 'shadow-partner-form0-v1',
    label: '相手だけフォーム比重0',
    rule: '◎は本予想のまま固定し、2位以下をフォーム比重0の順位で並べ替える。未採用のシャドー候補。',
  },
  {
    key: 'ShadowMarket55', version: 'shadow-market55-alpha75-miss05-v1',
    label: '市場0.55＋近走α0.75＋欠損0.5',
    rule: '市場比重0.55・近走比重α0.75・欠損成分1つあたり0.5点減点。未採用のシャドー候補。',
  },
  {
    key: 'ShadowMarket65', version: 'shadow-market65-v1',
    label: '市場比重0.65',
    rule: '市場比重0.65（勝ち切り重視版）。未採用のシャドー候補。',
  },
  {
    key: 'ShadowForm180', version: 'shadow-form180-v1',
    label: 'フォーム半減期180日',
    rule: 'フォームの近さの半減期を90日から180日に延ばす。未採用のシャドー候補。',
  },
] as const;

export type ShadowKey = typeof SHADOW_CANDIDATES[number]['key'];

// 順位付き行へ、順序を保つ単調なスコアを付け直す（保存形式の score 必須対策）。
// 元スコアが使える馬はその値を尊重しつつ、順序と矛盾しないよう最小間隔を保証する。
function withOrderedScores(rows: any[]): any[] {
  const ranked = rows.filter(h => finite(h._rank) !== null)
    .slice().sort((a, b) => Number(a._rank) - Number(b._rank));
  const scoreById = new Map<string, number>();
  let prev = Infinity;
  ranked.forEach((h, i) => {
    let s = finite(h._finalScore);
    if (s === null || s >= prev) s = prev === Infinity ? 100 - i : prev - 0.001;
    scoreById.set(String(h.id), s);
    prev = s;
  });
  return rows.map(h => scoreById.has(String(h.id))
    ? { ...h, _finalScore: scoreById.get(String(h.id)) }
    : { ...h, _finalScore: null, _rank: null, _autoMark: '' });
}

// current は本予想の順位付き行（◎固定に使う）。computed は主計算の入力。
export function shadowRankings(computed: any[], meta: any, current: any[]): Record<ShadowKey, any[]> {
  const partnerBase = calculateMainRanking(computed, meta, { formWeight: 0 });
  const head = (current || []).filter(h => finite(h._rank) === 1 && !nonStarter(h))[0];
  let partner = partnerBase;
  if (head) {
    const rest = partnerBase.filter(h => finite(h._rank) !== null && String(h.id) !== String(head.id))
      .slice().sort((a, b) => Number(a._rank) - Number(b._rank));
    const order = new Map<string, number>([[String(head.id), 1], ...rest.map((h, i) => [String(h.id), i + 2] as [string, number])]);
    partner = partnerBase.map(h => order.has(String(h.id))
      ? { ...h, _rank: order.get(String(h.id)) }
      : { ...h, _rank: null });
  }
  return {
    ShadowPartnerForm0: withOrderedScores(partner),
    ShadowMarket55: calculateMainRanking(computed, meta, { marketWeight: 0.55, recentAlpha: 0.75, missingPenalty: 0.5 }),
    ShadowMarket65: calculateMainRanking(computed, meta, { marketWeight: 0.65 }),
    ShadowForm180: calculateMainRanking(computed, meta, { formHalfLifeDays: 180 }),
  };
}
