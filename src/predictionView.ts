// 予想ページ（全馬ランキング1画面表示）用の表示専用ヘルパー。
// 計算・印・保存形式には一切影響しない。勝率/3着内率は既存の
// fieldProbabilities（Plackett-Luce、3着内は厳密計算）が付けた
// _winRate/_placeRate をそのまま表示し、期待値 = 勝率 × 単勝オッズ。

const num = (v: any): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};

// 枠番: 馬番ではなく頭数基準の標準配分。8頭以下は馬番=枠番。
// 9頭以上は外枠側から2頭ずつ入る（例: 14頭は1・2枠が1頭、3〜8枠が2頭）。
export function frameNumber(umaban: any, fieldSize: number): number | null {
  const u = num(umaban);
  if (u === null || u < 1 || !Number.isFinite(fieldSize) || fieldSize < 1) return null;
  if (fieldSize <= 8) return Math.min(8, u);
  const base = Math.floor(fieldSize / 8);
  const rem = fieldSize % 8;
  // 枠1..(8-rem) は base 頭、残りの外枠は base+1 頭
  let rest = u;
  for (let frame = 1; frame <= 8; frame++) {
    const size = frame <= 8 - rem ? base : base + 1;
    if (rest <= size) return frame;
    rest -= size;
  }
  return 8;
}

export const FRAME_COLORS: Record<number, { bg: string; text: string; border: string }> = {
  1: { bg: "#FFFFFF", text: "#111111", border: "#111111" },
  2: { bg: "#111111", text: "#FFFFFF", border: "#111111" },
  3: { bg: "#D0342C", text: "#FFFFFF", border: "#D0342C" },
  4: { bg: "#1E5FBF", text: "#FFFFFF", border: "#1E5FBF" },
  5: { bg: "#F2C11B", text: "#111111", border: "#F2C11B" },
  6: { bg: "#2E8B4E", text: "#FFFFFF", border: "#2E8B4E" },
  7: { bg: "#E07B1E", text: "#FFFFFF", border: "#E07B1E" },
  8: { bg: "#E77FB3", text: "#111111", border: "#E77FB3" },
};

export function expectedValue(winRate: any, odds: any): number | null {
  const p = num(winRate);
  const o = num(odds);
  if (p === null || o === null || o <= 0) return null;
  return p * o;
}

export const formatPct = (v: any): string => {
  const n = num(v);
  return n === null ? "-" : `${(n * 100).toFixed(1)}%`;
};

export const formatEv = (v: number | null): string =>
  v === null || !Number.isFinite(v) ? "-" : v.toFixed(2);

export const formatOdds = (v: any): string => {
  const n = num(v);
  return n === null || n <= 0 ? "-" : n.toFixed(1);
};

// 堅さラベル: 既存の波乱度ラベルを土台に、◎の勝率が突出していれば「1強」。
export function hardnessLabel(chaosLabel: string, topWinRate: any, secondWinRate: any): string {
  const top = num(topWinRate);
  const second = num(secondWinRate);
  if (top !== null && top >= 0.35 && (second === null || top >= second * 1.8)) return "1強";
  if (chaosLabel === "堅い") return "堅め";
  if (chaosLabel === "やや堅い") return "やや堅め";
  if (chaosLabel === "中波乱") return "混戦";
  if (chaosLabel === "波乱") return "波乱";
  return chaosLabel || "未判定";
}

// "HH:MM" から分を引く（買い目時刻=発走10分前など）。日跨ぎは24時表記で丸める。
export function shiftTime(hhmm: string, deltaMinutes: number): string | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(hhmm || "").trim());
  if (!m) return null;
  const total = ((Number(m[1]) * 60 + Number(m[2]) + deltaMinutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, "0")}:${String(total % 60).padStart(2, "0")}`;
}

// 発走（JST）までの残り分。締切は発走2分前として呼び出し側で引く。
export function minutesUntilStart(raceDate: string, startTime: string, now: Date): number | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raceDate || "") || !/^\d{1,2}:\d{2}$/.test(startTime || "")) return null;
  const t = Date.parse(`${raceDate}T${startTime.padStart(5, "0")}:00+09:00`);
  if (!Number.isFinite(t)) return null;
  return Math.floor((t - now.getTime()) / 60000);
}

// 次のレース: 同日で発走が現在以降のうち最も早いもの。過去日・未来日は対象外。
export function nextRaceNo(
  races: { raceNo: number; startTime?: string | null }[],
  raceDate: string,
  now: Date,
): number | null {
  let best: { raceNo: number; minutes: number } | null = null;
  for (const r of races) {
    if (!r.startTime) continue;
    const minutes = minutesUntilStart(raceDate, r.startTime, now);
    if (minutes === null || minutes < 0) continue;
    if (!best || minutes < best.minutes) best = { raceNo: r.raceNo, minutes };
  }
  return best ? best.raceNo : null;
}

export interface RankingRow {
  id: string;
  rank: number | null;
  mark: string;
  umaban: string;
  name: string;
  frame: number | null;
  winRate: number | null;
  placeRate: number | null;
  ninki: number | null;
  odds: number | null;
  ev: number | null;
  finish: number | null;
  status: string;
}

// 全馬を順位順に並べる。取消・除外（順位なし）は最下部に馬番順。
// 印は既存ロジック（手動印優先、なければ自動印）のまま。消は作らない。
export function rankingRows(horses: any[]): RankingRow[] {
  const list = (horses || []).filter((h: any) => h && h.umaban !== undefined && h.umaban !== "");
  const fieldSize = list.length;
  const rows = list.map((h: any) => {
    const odds = num(h.odds);
    const winRate = num(h._winRate);
    return {
      id: String(h.id ?? h.umaban),
      rank: num(h._rank),
      mark: String(h.mark || h._autoMark || ""),
      umaban: String(h.umaban),
      name: String(h.name || ""),
      frame: frameNumber(h.umaban, fieldSize),
      winRate,
      placeRate: num(h._placeRate),
      ninki: num(h.ninki),
      odds: odds !== null && odds > 0 ? odds : null,
      ev: expectedValue(winRate, odds),
      finish: num(h.finish),
      status: String(h.raceStatus || ""),
    };
  });
  return rows.sort((a, b) => {
    if (a.rank !== null && b.rank !== null) return a.rank - b.rank || Number(a.umaban) - Number(b.umaban);
    if (a.rank !== null) return -1;
    if (b.rank !== null) return 1;
    return Number(a.umaban) - Number(b.umaban);
  });
}

// 保存時刻ラベル（JST）。当日なら時刻のみ、前日なら「前日 HH:MM」、それ以外は月/日。
export function savedAtLabel(iso: string | null | undefined, raceDate: string): string | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (!Number.isFinite(t)) return null;
  const d = new Date(t);
  const jst = new Date(t + 9 * 3600 * 1000);
  const date = jst.toISOString().slice(0, 10);
  const hm = d.toLocaleTimeString("en-GB", { timeZone: "Asia/Tokyo", hour: "2-digit", minute: "2-digit" });
  if (date === raceDate) return `${hm} 保存`;
  const prev = new Date(Date.parse(`${raceDate}T00:00:00+09:00`) - 86400000);
  const prevDate = new Date(prev.getTime() + 9 * 3600 * 1000).toISOString().slice(0, 10);
  if (date === prevDate) return `前日 ${hm} 保存`;
  return `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))} ${hm} 保存`;
}
