import { describe, expect, it } from "vitest";
import { autoPaceScore, paceLabelFromScore, resolvePaceScore } from "./paceCalibration";

describe("paceCalibration 2026-12-23", () => {
  it("AUTOでS/M/Hに振れる", () => {
    expect(paceLabelFromScore(resolvePaceScore("AUTO", 1, 0))).toBe("S");
    expect(paceLabelFromScore(resolvePaceScore("AUTO", 4, 1))).toBe("M");
    expect(paceLabelFromScore(resolvePaceScore("AUTO", 7, 2))).toBe("H");
  });
  it("前方勢が多いほどスコアが上がる", () => {
    expect(autoPaceScore(6, 1)).toBeGreaterThan(autoPaceScore(3, 1));
    expect(autoPaceScore(3, 2)).toBeGreaterThan(autoPaceScore(3, 0));
  });
  it("手動指定は従来どおりブレンド", () => {
    expect(resolvePaceScore("H", 1, 0)).toBeGreaterThan(resolvePaceScore("AUTO", 1, 0));
    expect(resolvePaceScore("S", 7, 2)).toBeLessThan(resolvePaceScore("AUTO", 7, 2));
  });
});
