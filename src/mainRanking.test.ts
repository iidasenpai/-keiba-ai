import { describe, it, expect } from 'vitest';
import { calculateMainRanking, coreScore, formScore } from './mainRanking';

const meta = { track: '船橋', distance: '1500', surface: 'ダート', raceDate: '2026-12-11' };
const horse = (umaban: number, over: any = {}) => ({
  id: String(umaban), umaban: String(umaban), name: '馬' + umaban, raceStatus: '',
  _base: 50, _recentIndex: 50, _trainingScore: null, _commentScore: null, odds: '', ...over,
});

describe('本予想 v12.9 主計算', () => {
  it('近走比重α0.85と調教・コメント加点', () => {
    expect(coreScore(horse(1, { _base: 40, _recentIndex: 60 }))).toBeCloseTo(57, 10);
    expect(coreScore(horse(1, { _trainingScore: 77, _commentScore: 65 }))).toBeCloseTo(50 + 1 + 1, 10);
    expect(coreScore(horse(1, { _recentIndex: null }))).toBeNull();
  });

  it('オッズが欠けたら市場混合せずモデル順位のまま', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 60, _recentIndex: 60, odds: '10.0' }),
      horse(2, { _base: 40, _recentIndex: 40, odds: '' }),
    ], meta);
    expect(rows.find(h => h.umaban === '1')?._rank).toBe(1);
    expect(rows.every(h => h._marketMixed === false)).toBe(true);
  });

  it('オッズがそろえば市場50%混合で順位が動く', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 52, _recentIndex: 52, odds: '50.0' }),
      horse(2, { _base: 50, _recentIndex: 50, odds: '1.5' }),
      horse(3, { _base: 30, _recentIndex: 30, odds: '80.0' }),
    ], meta);
    expect(rows.find(h => h.umaban === '2')?._rank).toBe(1);
    expect(rows.every(h => h._marketMixed === true)).toBe(true);
  });

  it('指数なし馬は未知ラベル維持で中央値救済される', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 70, _recentIndex: 70 }),
      horse(2, { _base: 50, _recentIndex: 50 }),
      horse(3, { _base: null, _recentIndex: null }),
      horse(4, { _base: 30, _recentIndex: 30 }),
    ], meta);
    const rescued = rows.find(h => h.umaban === '3');
    expect(rescued?._unknownAbility).toBe(true);
    expect(rescued?._rank).not.toBeNull();
    expect(rescued?._modelScore).toBe(50);
  });

  it('取消馬には順位を付けない', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 70, _recentIndex: 70 }),
      horse(2, { raceStatus: '取消', _base: 90, _recentIndex: 90 }),
    ], meta);
    expect(rows.find(h => h.umaban === '2')?._rank).toBeNull();
    expect(rows.find(h => h.umaban === '1')?._autoMark).toBe('◎');
  });

  it('フォーム点は材料なしでnull、同場好走で高くなる', () => {
    expect(formScore(horse(1), meta, 12)).toBeNull();
    const good = formScore(horse(1, {
      pastRunEvidence: [{ date: '2026-11-20', track: '船橋', surface: 'ダート', distance: 1500, fieldSize: 12, positions: [2, 2, 1, 1] }],
    }), meta, 12);
    const bad = formScore(horse(1, {
      pastRunEvidence: [{ date: '2026-11-20', track: '船橋', surface: 'ダート', distance: 1500, fieldSize: 12, positions: [10, 10, 11, 12] }],
    }), meta, 12);
    expect(good).not.toBeNull();
    expect(bad).not.toBeNull();
    expect(good!).toBeGreaterThan(bad!);
  });

  it('指数が全馬無いレース（ばんえい等）はフォーム点のみで順位・印・勝率が付く', () => {
    const run = (pos: number) => [{ date: '2026-11-20', track: '帯広', surface: 'ダート', distance: 200, fieldSize: 8, positions: [pos, pos, pos] }];
    const baneiMeta = { track: '帯広', distance: '200', surface: 'ダート', raceDate: '2026-12-14' };
    const rows = calculateMainRanking([
      horse(1, { _base: null, _recentIndex: null, pastRunEvidence: run(1) }),
      horse(2, { _base: null, _recentIndex: null, pastRunEvidence: run(4) }),
      horse(3, { _base: null, _recentIndex: null, pastRunEvidence: run(8) }),
      horse(4, { _base: null, _recentIndex: null }),
    ], baneiMeta);
    expect(rows.find(h => h.umaban === '1')?._rank).toBe(1);
    expect(rows.find(h => h.umaban === '1')?._autoMark).toBe('◎');
    expect(rows.find(h => h.umaban === '3')?._rank).toBe(4);
    // フォーム材料なし馬は中央値配置で順位が付く
    expect(rows.find(h => h.umaban === '4')?._rank).not.toBeNull();
    expect(rows.every(h => h._formOnlyRanking === true)).toBe(true);
    const totalWin = rows.reduce((a, h) => a + h._winRate, 0);
    expect(totalWin).toBeCloseTo(1, 6);
    expect(rows.find(h => h.umaban === '1')?._winRate).toBeGreaterThan(rows.find(h => h.umaban === '3')?._winRate);
  });

  it('指数もフォーム材料も無いレースは従来どおり順位なし', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: null, _recentIndex: null }),
      horse(2, { _base: null, _recentIndex: null }),
    ], meta);
    expect(rows.every(h => h._rank === null && h._autoMark === '')).toBe(true);
  });

  it('13頭以上では印が8頭まで付く', () => {
    const rows = calculateMainRanking(
      Array.from({ length: 13 }, (_, i) => horse(i + 1, { _base: 60 - i, _recentIndex: 60 - i })), meta);
    expect(rows.filter(h => h._autoMark).length).toBe(8);
  });
});

describe('精度複合3点 v13.0', () => {
  const sonoda = { track: '園田', distance: '1230', surface: 'ダート', raceDate: '2026-12-24' };
  it('調教弱気語で-6', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 60, _recentIndex: 60, trainingNote: 'もう一追い欲しい →\n中間軽め' }),
      horse(2, { _base: 58, _recentIndex: 58, trainingNote: '順調 →' }),
    ], sonoda);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.weak).toBe(-6);
    expect(rows.find(h => h.umaban === '2')?._rank).toBe(1);
  });
  it('追込×直線240m以下で-4、長直線では減点なし', () => {
    const closer = { runningStyle: '追', pastRunEvidence: [
      { date: '2026-12-01', track: '園田', surface: 'ダート', distance: 1230, fieldSize: 10, positions: [9, 9, 8, 5] },
      { date: '2026-11-20', track: '園田', surface: 'ダート', distance: 1230, fieldSize: 10, positions: [10, 9, 7, 4] },
    ]};
    const rows = calculateMainRanking([horse(1, { _base: 60, _recentIndex: 60, ...closer }), horse(2, { _base: 58, _recentIndex: 58 })], sonoda);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.closer).toBe(-4);
    const oi = calculateMainRanking([horse(1, { _base: 60, _recentIndex: 60, ...closer }), horse(2, { _base: 58, _recentIndex: 58 })],
      { track: '大井', distance: '1200', surface: 'ダート', raceDate: '2026-12-24' });
    expect(oi.find(h => h.umaban === '1')?._accuracyAdjDetail.closer).toBe(0);
  });
  it('補正前6-7位×朝人気5以内で+3', () => {
    const mk = (n: number, score: number, odds: string) => horse(n, { _base: score, _recentIndex: score, odds });
    const rows = calculateMainRanking([
      mk(1, 70, '2.0'), mk(2, 68, '3.0'), mk(3, 66, '4.0'), mk(4, 64, '5.0'),
      mk(5, 62, '6.0'), mk(6, 60, '2.5'), mk(7, 58, '30.0'), mk(8, 40, '50.0'),
    ], sonoda);
    const six = rows.find(h => h.umaban === '6');
    expect(six?._accuracyAdjDetail.swap).toBe(3);
  });
});

describe('精度修正 v13.1', () => {
  const sonoda = { track: '園田', distance: '1230', surface: 'ダート', raceDate: '2026-12-29' };
  it('弱気語「この一追いで良化」は減点しない、他4語は-6維持', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 60, _recentIndex: 60, trainingNote: 'この一追いで良化 ↗\n中間' }),
      horse(2, { _base: 58, _recentIndex: 58, trainingNote: '力強さに欠け →' }),
    ], sonoda);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.weak).toBe(0);
    expect(rows.find(h => h.umaban === '2')?._accuracyAdjDetail.weak).toBe(-6);
  });
  it('調教↗で+1.5、→では加点なし', () => {
    const rows = calculateMainRanking([
      horse(1, { _base: 60, _recentIndex: 60, trainingNote: '順調 ↗' }),
      horse(2, { _base: 58, _recentIndex: 58, trainingNote: '順調 →' }),
      horse(3, { _base: 56, _recentIndex: 56, trainingNote: '順調 ↘' }),
    ], sonoda);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.arrow).toBe(1.5);
    expect(rows.find(h => h.umaban === '2')?._accuracyAdjDetail.arrow).toBe(0);
    expect(rows.find(h => h.umaban === '3')?._accuracyAdjDetail.arrow).toBe(0);
  });
  it('近走指数3位以内に+2、4位以下はなし', () => {
    const rows = calculateMainRanking([70, 68, 66, 64].map((v, i) => horse(i + 1, { _base: v, _recentIndex: v })), sonoda);
    expect(rows.find(h => h.umaban === '3')?._accuracyAdjDetail.recentTop3).toBe(2);
    expect(rows.find(h => h.umaban === '4')?._accuracyAdjDetail.recentTop3).toBe(0);
    expect(rows.find(h => h.umaban === '4')?._accuracyAdjDetail.recentRank).toBe(4);
  });
  it('補正前6-7位×逃げで+3、人気境界と重なっても合計+3頭打ち', () => {
    const mk = (n: number, score: number, odds: string, over: any = {}) => horse(n, { _base: score, _recentIndex: score, odds, ...over });
    const rows = calculateMainRanking([
      mk(1, 70, '2.0'), mk(2, 68, '3.0'), mk(3, 66, '4.0'), mk(4, 64, '5.0'),
      mk(5, 62, '6.0'), mk(6, 60, '2.5', { runningStyle: '逃' }), mk(7, 58, '30.0', { runningStyle: '逃' }), mk(8, 40, '50.0'),
    ], sonoda);
    const six = rows.find(h => h.umaban === '6');
    expect(six?._accuracyAdjDetail.swap).toBe(3);
    expect(six?._accuracyAdjDetail.escape).toBe(3);
    expect(six?._accuracyAdjDetail.boundaryBonus).toBe(3);
    const seven = rows.find(h => h.umaban === '7');
    expect(seven?._accuracyAdjDetail.swap).toBe(0);
    expect(seven?._accuracyAdjDetail.escape).toBe(3);
    expect(seven?._accuracyAdjDetail.boundaryBonus).toBe(3);
  });
  it('逃げでも補正前5位以内なら境界加点なし', () => {
    const rows = calculateMainRanking([70, 68, 66, 64, 62, 60].map((v, i) =>
      horse(i + 1, { _base: v, _recentIndex: v, runningStyle: i === 0 ? '逃' : '差' })), sonoda);
    expect(rows.find(h => h.umaban === '1')?._accuracyAdjDetail.escape).toBe(0);
  });
});
