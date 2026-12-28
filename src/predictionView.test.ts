import { describe, expect, it } from "vitest";
import {
  expectedValue, formatEv, formatPct, frameNumber, hardnessLabel,
  minutesUntilStart, nextRaceNo, rankingRows, savedAtLabel, shiftTime,
} from "./predictionView";

describe("frameNumber", () => {
  it("8頭以下は馬番=枠番", () => {
    expect(frameNumber(1, 8)).toBe(1);
    expect(frameNumber(8, 8)).toBe(8);
    expect(frameNumber(5, 6)).toBe(5);
  });
  it("14頭は参考画像通り1・2枠が1頭、3〜8枠が2頭", () => {
    const map = Array.from({ length: 14 }, (_, i) => frameNumber(i + 1, 14));
    expect(map).toEqual([1, 2, 3, 3, 4, 4, 5, 5, 6, 6, 7, 7, 8, 8]);
  });
  it("16頭は全枠2頭、18頭は7・8枠が3頭", () => {
    expect(frameNumber(16, 16)).toBe(8);
    expect(frameNumber(2, 16)).toBe(1);
    expect(frameNumber(18, 18)).toBe(8);
    expect(frameNumber(13, 18)).toBe(7);
    expect(frameNumber(12, 18)).toBe(6);
  });
  it("不正値はnull", () => {
    expect(frameNumber("", 14)).toBeNull();
    expect(frameNumber(3, 0)).toBeNull();
  });
});

describe("expectedValue / format", () => {
  it("期待値=勝率×単勝", () => {
    expect(expectedValue(0.402, 2.5)).toBeCloseTo(1.005);
    expect(formatEv(expectedValue(0.402, 2.5))).toBe("1.01");
  });
  it("オッズ欠損はnull→-", () => {
    expect(expectedValue(0.4, "")).toBeNull();
    expect(expectedValue(0.4, null)).toBeNull();
    expect(formatEv(null)).toBe("-");
    expect(formatPct(null)).toBe("-");
    expect(formatPct(0.402)).toBe("40.2%");
  });
});

describe("hardnessLabel", () => {
  it("勝率突出は1強", () => {
    expect(hardnessLabel("やや堅い", 0.402, 0.191)).toBe("1強");
  });
  it("それ以外は波乱度ラベル変換", () => {
    expect(hardnessLabel("堅い", 0.2, 0.18)).toBe("堅め");
    expect(hardnessLabel("中波乱", 0.15, 0.14)).toBe("混戦");
    expect(hardnessLabel("波乱", 0.12, 0.11)).toBe("波乱");
  });
});

describe("時刻", () => {
  it("買い目時刻は発走10分前", () => {
    expect(shiftTime("10:50", -10)).toBe("10:40");
    expect(shiftTime("00:05", -10)).toBe("23:55");
    expect(shiftTime("", -10)).toBeNull();
  });
  it("残り分と次のレース", () => {
    const now = new Date("2026-12-29T08:26:00+09:00");
    expect(minutesUntilStart("2026-12-29", "10:50", now)).toBe(144);
    const races = [
      { raceNo: 1, startTime: "10:50" },
      { raceNo: 2, startTime: "11:25" },
    ];
    expect(nextRaceNo(races, "2026-12-29", now)).toBe(1);
    expect(nextRaceNo(races, "2026-12-29", new Date("2026-12-29T11:00:00+09:00"))).toBe(2);
    expect(nextRaceNo(races, "2026-12-28", now)).toBeNull();
  });
  it("保存時刻ラベル", () => {
    expect(savedAtLabel("2026-12-28T12:41:00Z", "2026-12-29")).toBe("前日 21:41 保存");
    expect(savedAtLabel("2026-12-29T00:41:00Z", "2026-12-29")).toBe("09:41 保存");
    expect(savedAtLabel(null, "2026-12-29")).toBeNull();
  });
});

describe("rankingRows", () => {
  it("全馬を順位順、取消は最下部、印は既存のまま", () => {
    const rows = rankingRows([
      { id: "a", umaban: "6", name: "トフィー", _rank: 1, _autoMark: "◎", _winRate: 0.402, _placeRate: 0.673, ninki: "", odds: "" },
      { id: "b", umaban: "11", name: "アーヴァイン", _rank: 2, _autoMark: "○", _winRate: 0.191, _placeRate: 0.512, ninki: 2, odds: 4.5 },
      { id: "c", umaban: "3", name: "取消馬", _rank: null, _autoMark: "", raceStatus: "取消" },
      { id: "d", umaban: "1", name: "無印馬", _rank: 3, _autoMark: "", _winRate: 0.028, _placeRate: 0.158, finish: 2 },
    ]);
    expect(rows.map((r) => r.umaban)).toEqual(["6", "11", "1", "3"]);
    expect(rows[0].mark).toBe("◎");
    expect(rows[0].ev).toBeNull();
    expect(rows[1].ev).toBeCloseTo(0.191 * 4.5);
    expect(rows[2].mark).toBe("");
    expect(rows[2].finish).toBe(2);
    expect(rows[3].status).toBe("取消");
  });
});
