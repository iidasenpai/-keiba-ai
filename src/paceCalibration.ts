// ペース判定較正 2026-12-23: 実通過順 formal154R で検証。
// 旧pressure式は前半ラップと無相関(ρ-0.04)でAUTO全M化していた。
// 脚質構成 frontCount(逃+先) が相関(ρ+0.33)。分布 S18%/M63%/H19%。
// Hで差追の馬券内率は下がる(26→24→19%)。表示・隊列補正のみで印には未反映。
export function autoPaceScore(frontCount: number, escapeStyleCount: number): number {
  const raw = Math.round(50 + 6 * (frontCount - 3.5) + 3 * (escapeStyleCount - 1));
  return Math.max(12, Math.min(90, raw));
}

export function paceLabelFromScore(score: number): "S" | "M" | "H" {
  return score >= 62 ? "H" : score <= 40 ? "S" : "M";
}

export function resolvePaceScore(paceType: string, frontCount: number, escapeStyleCount: number): number {
  const auto = autoPaceScore(frontCount, escapeStyleCount);
  if (paceType === "H" || paceType === "S" || paceType === "M") {
    const base = paceType === "H" ? 72 : paceType === "S" ? 28 : 50;
    return Math.round(Math.max(12, Math.min(90, base * 0.72 + auto * 0.28)));
  }
  return auto; // AUTOは圧縮しない
}
