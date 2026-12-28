import DeferredDetails,{useDesktopLayout,databasePage} from './DeferredDetails';
import {oiPeakCandidate} from './oiPeakCandidate';
import HorseInsightCard from './HorseInsightCard';
import {historyIndex} from './horseInsights';
import {nagoyaHeadRecent,sonodaAuxInputs} from './venueEvaluation';
import {oiModel,OI_MODEL_BUILD,OI_MODEL_VERSION} from './oiModel';
import OiModelPanel from './OiModelPanel';
import {venueModel,VENUE_MODEL_VERSION} from './venueModel';
import VenueModelPanel from './VenueModelPanel';
import {probabilityCandidates} from './probabilityCandidates';
import {calculateMainRanking} from './mainRanking';
import {resolvePaceScore,paceLabelFromScore} from './paceCalibration';
import {shadowRankings} from './shadowCandidates';
import CombinedReferencePanel from './CombinedReferencePanel';
import {structuredTrainingFields,trainingCandidateInputs} from './structuredTraining';
import TrainingEvidencePanel from './TrainingEvidencePanel';
import {trainingAssessment} from './assessments';
import {conditionCandidate} from './conditionCandidate';
import ConditionEvidencePanel from './ConditionEvidencePanel';
import {structuredFormFields,sourceDetailIssues,raceClassFromName,uncertainty,simple85} from './evidenceReview';
import { useState, useEffect, useMemo, useCallback, useRef, lazy, Suspense } from "react";
import { SNAPSHOT_KEY } from "./storage";
import { finite, validWeights, observed, cleanInputs, fieldAudit, estimatePace, paceExpected, scoreParts, fieldProbabilities, scoreComment, MODEL_VERSION, MODEL_BUILD, ACTIVE_FACTORS, eligibleHistory, eventKey, raceInstant, outcomeStats, verifiedBeforeStart, latestLearning, encodeArchive, decodeArchive, nonStarter } from './modelSafety';
import { learningCompatible } from './modelSafety';
import {planDraftUpdate,sourceFingerprint,missingSupplemental,inputWarnings,savedForDraft} from './predictionUpdates';
import ModelComparisonPanel from './ModelComparisonPanel';
import {styleFixedInputs} from './styleCandidate';
import WeightLabPanel from './WeightLabPanel';
import AuditPanel from './AuditPanel';
import BatchImportPanel from './BatchImportPanel';
import ResultImportPanel from './ResultImportPanel';
import {planResultImport} from './resultImport';
import {indexFields,prepareBatch} from './sourceImport';
import {snapshotFromHorses,mergeMarketSnapshots,keepExistingMarketOnHorses,marketSourceEntry} from './marketSnapshot';
import { clone, resultIssues, predictionView, sameField, orderedPrediction, chronological, makeLock, applyResult, mergeImport, abSummary, displayPrediction } from "./raceIntegrity";
import { advanceBatchFlush } from './batchPersist';
import { JOURNAL_INDEX_KEY, journalKey, parseJournalIndex, planJournalWrites, mergeJournalRecords } from './batchJournal';
import { packArchiveRecord, unpackArchiveRecord } from './archivePacking';
import { ARCHIVE_BUCKET_COUNT, archiveBucketKey, planArchiveChunkWrites, orderArchiveRecords } from './archiveChunks';
import { assessShobu, normalizeGomaAxis, shobuFromLock } from './shobuRace';
import { FRAME_COLORS, formatEv, formatOdds, formatPct, hardnessLabel, minutesUntilStart, nextRaceNo, rankingRows, savedAtLabel, shiftTime } from './predictionView';

// ---- 地方競馬 8枠カラー ----
const WAKU_COLORS = {
  1: { bg: "#FFFFFF", text: "#111111", border: "#111111" },
  2: { bg: "#111111", text: "#FFFFFF", border: "#111111" },
  3: { bg: "#D0342C", text: "#FFFFFF", border: "#D0342C" },
  4: { bg: "#1E5FBF", text: "#FFFFFF", border: "#1E5FBF" },
  5: { bg: "#F2C11B", text: "#111111", border: "#F2C11B" },
  6: { bg: "#2E8B4E", text: "#FFFFFF", border: "#2E8B4E" },
  7: { bg: "#E07B1E", text: "#FFFFFF", border: "#E07B1E" },
  8: { bg: "#E77FB3", text: "#111111", border: "#E77FB3" },
};
const wakuOf = (umaban) => {
  const n = Number(umaban);
  if (!Number.isFinite(n)) return null;
  return (((n - 1) % 8) + 8) % 8 + 1;
};

const NAR_TRACKS = ["帯広", "門別", "盛岡", "水沢", "浦和", "船橋", "大井", "川崎", "金沢", "笠松", "名古屋", "園田", "姫路", "高知", "佐賀"];
const GOINGS = ["未確認", "良", "稍重", "重", "不良"];
const RUNNING_STYLES = ["", "逃", "先", "差", "追", "自在"];
const JRA_TRACKS = ["札幌","函館","福島","新潟","東京","中山","中京","京都","阪神","小倉"];
const COMMENT_TRAINING_TRACKS = ["浦和","船橋","大井","川崎","門別","園田"];

// 会場・距離の表記揺れを吸収して、全機能で「同場同距離」を同じ基準で判定する。
const normalizeDigits = (v:any) => String(v ?? "").replace(/[０-９]/g, (d)=>String(d.charCodeAt(0)-0xFEE0));
const normalizeTrackName = (v:any) => {
  let s = normalizeDigits(v).replace(/[\s　]/g, "").replace(/競馬場/g, "").replace(/競馬/g, "");
  s = s.replace(/(?:ダート|ダ|芝).*$/g, "").replace(/\d.*$/g, "");
  const all = [...NAR_TRACKS, ...JRA_TRACKS];
  return all.find((t)=>s.includes(t)) || s;
};
const normalizeDistanceValue = (v:any) => {
  const s = normalizeDigits(v).replace(/[,，\s　]/g, "");
  const m = s.match(/(\d{3,4})/);
  return m ? Number(m[1]) : 0;
};
const sameTrackName = (a:any,b:any) => !!normalizeTrackName(a) && normalizeTrackName(a) === normalizeTrackName(b);
const sameDistanceValue = (a:any,b:any) => {
  const x=normalizeDistanceValue(a), y=normalizeDistanceValue(b);
  return x>0 && y>0 && x===y;
};
const sameTrackDistance = (ta:any,da:any,tb:any,db:any) => sameTrackName(ta,tb) && sameDistanceValue(da,db);
const PACE_TYPES = ["AUTO", "S", "M", "H"];
const TRAINING_SCORE = { S: 3.0, A: 2.0, B: 0.8, C: 0, D: -1.5 };
const GRADE_TO_TRAINING_100 = { S: 92, A: 82, B: 70, C: 56, D: 40 };
const MARK_ORDER = { "◎": 0, "○": 1, "▲": 2, "△": 3, "☆": 4, "": 9 };
const DEFAULT_LEARNED = Object.fromEntries(ACTIVE_FACTORS.map(k=>[k,1]));

const scoreCommentText = scoreComment;

const STYLE_PACE_SCORE = {
  S: { "逃": 2.2, "先": 1.4, "差": -0.4, "追": -1.2, "自在": 0.3 },
  M: { "逃": 0.4, "先": 0.7, "差": 0.5, "追": 0.0, "自在": 0.6 },
  H: { "逃": -1.8, "先": -0.6, "差": 1.5, "追": 1.0, "自在": 0.8 },
};
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const emptyHorse = () => ({
  id: crypto.randomUUID(),
  umaban: "",
  mark: "",
  name: "",
  sex: "",
  weight: "",
  jockey: "",
  best: "", // 全体最高
  start: "",
  oikake: "", // 追走
  agari: "", // 上がり
  avg5: "", // 5走平均
  dist: "", // 距離指数
  course: "", // コース指数
  r3: "", r2: "", r1: "", // 3走 2走 前走
  odds: "",
  ninki: "",
  runningStyle: "",
  recentRuns: [], // 近5走の会場・距離・ペース・指数
  recentPositions: [], // 近走内容等から抽出した通過順
  styleConfidence: 0,
  layoffWeeks: null,
  jockeyChange: false,
  courseRecord: null,
  paceForecast: "",
  training: "B",
  trainingScore: "", // 調教100点
  trainingNote: "",
  groundFit: "", // 馬場適性 0-100
  classFit: "", // クラス適性 0-100
  jockeyIndex: "", // 騎手指数 0-100
  gateFit: "", // 枠順適性 0-100
  bodyChange: "", // 馬体重増減
  pedigreeFit: "", // 血統適性 0-100
  condition: "", // 状態評価 0-100
  comment: "", // 厩舎コメント
  finish: "", // 結果着順
});

const num = finite;

// 馬体重欄は「524(+4)」のような表記。補正に使うのは524kgではなく増減の+4。
const bodyChangeNum = (v) => {
  if (v === "" || v === null || v === undefined) return null;
  const text = String(v).trim();
  const m = text.match(/\(([+-]?\d+)\)/);
  if (m) return Number(m[1]);
  const m2 = text.match(/^[+-]?\d+$/);
  if (m2) return Number(text);
  return null;
};

// 元データがない補助項目は「実データ」と混同しないよう中立値で補完する。
// 実測値・コメントから読み取れる情報はそれを優先し、推測できない項目は50（馬体増減は0）とする。
// これにより欠損のせいで総合指数の一部が丸ごと無効になることを防ぐ。
const autoCompleteHorseFactors = (horse:any, _race:any = {}) => cleanInputs(horse);

function cellClass(v) {
  if (v === null) return "bg-white text-gray-400";
  if (v >= 110) return "bg-orange-500 text-white font-bold";
  if (v >= 104) return "bg-amber-400 text-amber-900 font-bold";
  if (v >= 100) return "bg-yellow-100 text-amber-900";
  return "bg-white text-blue-700";
}

// v6以前は「学習値が1項目も動かなかった結果済みレース」を learnedApplied=false のまま保存していた。
// 実際には比較処理まで完了しているため、明示的に false かつ learningChanges={} のレースだけ安全に修復する。
// undefined の古いレースは勝手に学習済み扱いにしない。
const normalizeLearningAppliedFlag = (race:any) => {
  const validTop3 = (race?.horses || []).filter((h:any) => {
    const f = num(h.finish); return f !== null && f >= 1 && f <= 3;
  }).length === 3;
  const hasExplicitEmptyChanges = race?.learningChanges && typeof race.learningChanges === "object" && Object.keys(race.learningChanges).length === 0;
  if (race?.status === "completed" && validTop3 && race?.learnedApplied === false && hasExplicitEmptyChanges) {
    return { ...race, learnedApplied: true, learningNoChange: true };
  }
  return race;
};

// ---- かわいいピクセル馬（ドット絵・装飾専用。中央版JRA-AIと共通デザイン） ----
const PIXEL_HORSE_ROWS = [
  "..........................",
  "....................B.....",
  "...................BB.....",
  "..................BBBB....",
  ".................MBEBB....",
  "................MBBBBBB...",
  "...............MBBBBB.....",
  "..............MBBBB.......",
  "..M..........MBBBBBB......",
  ".MMM.......BBBBBBBBBB.....",
  "..MMMMBBBBBBBBBBBBBBB.....",
  "....BBBBBBBBBBBBBBBBBB....",
  ".....BBBBBBBBBBBBBBBB.....",
  ".....BB...BB....BB...BB...",
  ".....BB...BB....BB...BB...",
  ".....BB...BB....BB...BB...",
  ".....BB...BB....BB...BB...",
  "....MMM...MMM...MMM...MMM.",
];
const PIXEL_HORSE_COLORS: { [key: string]: string } = { B: "#cf8438", M: "#6e4520", E: "#2a1a0c" };
const PixelHorse = ({ size = 34 }: { size?: number }) => (
  <svg className="pixel-horse" width={size} height={Math.round((size * 18) / 26)} viewBox="0 0 26 18" aria-hidden="true" shapeRendering="crispEdges">
    {PIXEL_HORSE_ROWS.map((row, y) => row.split("").map((c, x) => PIXEL_HORSE_COLORS[c] ? <rect key={`${x}-${y}`} x={x} y={y} width={1.02} height={1.02} fill={PIXEL_HORSE_COLORS[c]} /> : null))}
  </svg>
);

const PerformanceDashboard=lazy(()=>import('./PerformanceDashboard'));
// 軽量化: 保存データ一覧を開いたときだけ必要なパネル（ZIP処理含む）は遅延読み込みする。
const HistoryDetailPanel=lazy(()=>import('./HistoryDetailPanel'));

// 展開予想図（隊列図）: 予想ページと入力タブで共通表示。表示のみで計算は flowPrediction の結果そのまま。
function FlowDiagram({flowPrediction, flowFocusId, setFlowFocusId}: any) {
  return (<>
    <div className="mt-3 space-y-3">
      {flowPrediction.stages.map((stage:any)=><div key={stage.label} className="flow-stage">
        <div className="flow-stage-head">
          <div className="text-sm font-black">{stage.label}</div>
          <div className="flex items-center gap-3"><span className="flow-stage-sub">信頼度 {stage.confidence}</span><span className="text-sm font-black">進行方向 {stage.direction==="left"?"←":"→"}</span></div>
        </div>
        <div className="flow-track">
          {[18,36,54,72,90].map((y)=><div key={`h-${y}`} className="flow-grid-h" style={{top:`${y}%`}} />)}
          {[10,20,30,40,50,60,70,80,90].map((x)=><div key={`v-${x}`} className="flow-grid-v" style={{left:`${x}%`}} />)}
          <div className="flow-edge" style={{top:8,left:8}}>内</div>
          <div className="flow-edge" style={{bottom:8,left:8}}>外</div>
          {stage.horses.map((h:any)=>{const wk=Number(h.flowWaku)||wakuOf(h.umaban); const wc=wk?WAKU_COLORS[wk]:{bg:"#fff",text:"#111",border:"#111"}; const active=String(flowFocusId)===String(h.id); return <button key={`${stage.label}-${h.id}`} onClick={()=>setFlowFocusId(active?"":String(h.id))} title={`${h.umaban} ${h.name}`} aria-label={`${h.umaban}番 ${h.name}`} className={`flow-horse${active?" active":""}`} style={{left:`${h.flowX}%`,top:`${h.flowY}%`,backgroundColor:wc.bg,color:wc.text,borderColor:wc.border}}>{h.umaban}</button>})}
        </div>
      </div>)}
    </div>
    {flowPrediction.focus ? <div className="flow-focus">
      <div className="flex items-center justify-between gap-2"><div className="text-xs font-black">{flowPrediction.focus.umaban} {flowPrediction.focus.name}</div><div className="flow-focus-sub">位置予測信頼度 {flowPrediction.focus.flowConfidence}</div></div>
      <div className="mt-1 flex flex-wrap gap-1">{(flowPrediction.focus.flowReasons||[]).map((r:string)=><span key={r} className="flow-reason">{r}</span>)}</div>
      {flowPrediction.focus.flowMovementText&&<div className="flow-move">予測変化：{flowPrediction.focus.flowMovementText}</div>}
      <div className="flow-note">馬番をもう一度タップすると閉じます。隊列は「最も起こりやすい1シナリオ」で、出遅れ・騎手判断・接触など当日の偶発要因は含みません。</div>
    </div> : <div className="flow-hint">馬番をタップすると、その位置予測に使った主な根拠を表示します。</div>}
  </>);
}

export default function NARPredictionTool() {
  const [batchInbox,setBatchInbox]=useState<any>(null);
  const [batchTask,setBatchTask]=useState<any>(null);
  const [batchSummary,setBatchSummary]=useState<any>(null);
  const batchCancel=useRef(false);
  const batchSaving=useRef('');
  // 一括読み込み中は全件アーカイブ書き込みを数レースごとにまとめる（batchPersist.ts）。
  // batchRunning: 自動保存がバッチ途中で全件書き込みを割り込ませないための印。
  // deferredPersist: メモリ上は保存済みだが、まだストレージへ書いていないレースがあるか。
  const batchRunning=useRef(false);
  const deferredPersist=useRef(false);
  // 保存再開対応(2026-12-25): 一括保存の途中経過ジャーナル。
  // journalIds=ジャーナルに書いてあるレースID、journaled=書いた時点の
  // オブジェクト、pendingJournal=書き込み失敗分の再試行待ち。
  const journalIds=useRef<string[]>([]);
  const journaled=useRef(new Map<string,any>());
  const pendingJournal=useRef<any[]>([]);
  const [raceName, setRaceName] = useState("");
  const [raceNo, setRaceNo] = useState("1");
  const [track, setTrack] = useState("大井");
  const [surface, setSurface] = useState("ダート");
  const [distance, setDistance] = useState("");
  const predictionBuild=track==='大井'&&[1200,1600].includes(Number(distance))?OI_MODEL_BUILD:MODEL_BUILD;
  const [going, setGoing] = useState("良");
  const [raceClass, setRaceClass] = useState("");
  const [paceType, setPaceType] = useState("AUTO");
  const [raceDate,setRaceDate]=useState('');
  const [startTime,setStartTime]=useState('');
  const [sourceName,setSourceName]=useState('');
  const [sourceRaceId,setSourceRaceId]=useState('');
  // ごま軸（v0.1軸の馬番）は勝負レース表示専用。朝ファイルから来る任意項目で、
  // 印・順位・スコアの計算には使わない。無いレースではバッジを出さない。
  const [gomaAxis,setGomaAxis]=useState<number|null>(null);
  const [revisionOf,setRevisionOf]=useState<string|null>(null);
  const [marketOn,setMarketOn]=useState(false);
  const scheduledStart=raceInstant(raceDate,startTime);
  const [learningOn, setLearningOn] = useState(true);
  const [learned, setLearned] = useState({ ...DEFAULT_LEARNED });
  const [historyCount, setHistoryCount] = useState(0);
  const [horses, setHorses] = useState([]);
  const [weights, setWeights] = useState({ best: 15, avg5: 50, dist: 15, course: 20 });
  const [agariBonus, setAgariBonus] = useState(false); // Legacy backup compatibility only; not an exposed prediction control.
  const [oddsOn, setOddsOn] = useState(false);
  const [decayScale, setDecayScale] = useState(8);
  const [oddsStrength, setOddsStrength] = useState(12);
  const [bulkText, setBulkText] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [exportText, setExportText] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [status, setStatus] = useState("");
  const [scanOpen, setScanOpen] = useState(true);
  const [scanActiveType, setScanActiveType] = useState("race");
  const [scanFiles, setScanFiles] = useState({ race: null, standard: null, recent: null, pace: null, comment: null });
  const [scanPreview, setScanPreview] = useState({});
  const [scanText, setScanText] = useState({ race: "", standard: "", recent: "", form: "", pace: "", comment: "", training: "" });
  const [azureDebug, setAzureDebug] = useState({});
  const [azureLastError, setAzureLastError] = useState("");
  const [scanProgress, setScanProgress] = useState(0);
  const [scanBusy, setScanBusy] = useState(false);
  const [scanLog, setScanLog] = useState("");
  const [savedRaces, setSavedRaces] = useState<any[]>([]);
  const [savedRacesOpen, setSavedRacesOpen] = useState(false);
  const [resultEntryMode, setResultEntryMode] = useState(false);
  const [activeSavedRaceId, setActiveSavedRaceId] = useState<string | null>(null);
  const [reviewRaceId, setReviewRaceId] = useState<string | null>(null);
  const [workspaceView,setWorkspaceView]=useState<'race'|'prediction'|'performance'>('race');
  const [nightMode,setNightMode]=useState(false);
  // 予想ページの「次のレース」「締切まで残り分」表示用。表示専用で計算には使わない。
  const [nowTick,setNowTick]=useState(()=>Date.now());
  useEffect(()=>{const t=setInterval(()=>setNowTick(Date.now()),30000);return ()=>clearInterval(t);},[]);
  const [evidenceOpen,setEvidenceOpen]=useState(false);
  const [uncertaintyOpen,setUncertaintyOpen]=useState(false);
  const [analysisTab, setAnalysisTab] = useState<"review"|"conditions"|"backtest">("review");
  const [resultOrderInput, setResultOrderInput] = useState("");
  const [learningHistory, setLearningHistory] = useState<any[]>([]);
  const [flowFocusId, setFlowFocusId] = useState<string>("");
  const [horseDbOpen, setHorseDbOpen] = useState(false);
  const [analysisOpen,setAnalysisOpen] = useState(false);
  const [savedPage, setSavedPage] = useState(0);
  const [backupBusy,setBackupBusy]=useState(false);
  const backupBusyRef=useRef(false);
  const [backupMessage,setBackupMessage]=useState('');
  const [backupReady,setBackupReady]=useState<{url:string;name:string;count:number;bytes:number}|null>(null);
  useEffect(()=>()=>{if(backupReady)URL.revokeObjectURL(backupReady.url);},[backupReady]);
  const desktopLayout=useDesktopLayout();
  const [desktopInsightsOpen,setDesktopInsightsOpen]=useState(false);
  const [mobileDetailIds,setMobileDetailIds]=useState<Set<string>>(()=>new Set());
  const [horseDbPage,setHorseDbPage]=useState(0);
  const [horseDbQuery, setHorseDbQuery] = useState("");
  const [horseDbSelected, setHorseDbSelected] = useState<string>("");

  const migrationBackup = useRef<any>(null);
  const committing = useRef(false);
  const automaticSave = useRef<Promise<void>|null>(null);
  const storageRevision = useRef(0);
  const archiveWritten = useRef<any[]|null>(null);
  // 保存安定化2(2026-12-29): アーカイブ256分割へ移行済みか。
  const archiveMigrated = useRef(false);
  const [batchFlushing,setBatchFlushing]=useState(false);
  const [storageReady, setStorageReady] = useState(false);
  // 起動高速化: 画面表示（loaded）と保存レース展開完了（storageReady）を分離する。
  // 展開が終わるまで保存系は一切書かない（persist側でも二重に止める）。
  const storageReadyRef = useRef(false);
  const [archiveState, setArchiveState] = useState<'loading'|'ready'|'error'>('loading');
  const live = useRef<any>({});
  const currentState = { engineVersion:12, batchInbox, raceDate, startTime, sourceName, sourceRaceId, gomaAxis, marketOn, revisionOf, raceName, raceNo, track, surface, distance, going, raceClass, paceType, learningOn, learned, historyCount, learningHistory, horses, weights, agariBonus, oddsOn, decayScale, oddsStrength, scanText };
  // 続き保存修正(2026-12-25): 一括保存中は savedRaces state を更新しない
  // （保存安定化）ため、描画のたびにここで live を古い state へ戻すと、
  // 遅延保存中の計算済みレースが live から消え、次のレース保存で
  // 上書きされてしまう（続き保存しても名古屋等が出ない原因）。
  // 遅延保存中、または live の方が件数が多い間は live 側を正とする
  // （保存レースは削除できないため件数は単調に増える）。
  live.current = { state: currentState, savedRaces: (deferredPersist.current || (Array.isArray(live.current.savedRaces) && live.current.savedRaces.length > savedRaces.length)) && Array.isArray(live.current.savedRaces) ? live.current.savedRaces : savedRaces };
  // 軽量化: 保存レースは更新時に新しいオブジェクトへ差し替わるため、レース単位の
  // 整合性判定・表示用変換はWeakMapで再利用する（結果は従来と同一）。
  const validHistoryCache = useRef(new WeakMap<any,any>());
  const validHistory = useMemo(() => savedRaces.flatMap((r:any)=>{
    if(r.status!=='completed')return [];
    let view=validHistoryCache.current.get(r);
    if(view===undefined){view=resultIssues(r).length?null:predictionView(r);validHistoryCache.current.set(r,view);}
    return view?[view]:[];
  }),[savedRaces]);
  // 軽量化: 学習対象レースの中身が変わっていない間は配列の同一性を保ち、
  // 学習系の全件再計算（replay・騎手・脚質・会場×距離等）が
  // 日付変更やレース切替のたびに走らないようにする（対象集合は従来と同一）。
  const learningRaceCache = useRef(new WeakMap<any,any>());
  const learningRacesRef = useRef<any[]>([]);
  const learningRaces = useMemo(() => {
    if(!learningOn){learningRacesRef.current=[];return learningRacesRef.current;}
    const next=eligibleHistory(validHistory,new Date(Math.min(Date.now(),scheduledStart?Date.parse(scheduledStart):raceDate?Date.parse(raceDate+'T00:00:00+09:00'):Date.now())).toISOString(),activeSavedRaceId||undefined).filter(r=>verifiedBeforeStart(r)&&learningCompatible(r.predictionLock,predictionBuild)).map((r:any)=>{
      let mapped=learningRaceCache.current.get(r);
      if(!mapped){mapped={...r,horses:r.horses.filter((h:any)=>!nonStarter(h))};learningRaceCache.current.set(r,mapped);}
      return mapped;
    });
    const prev=learningRacesRef.current;
    if(prev.length===next.length&&prev.every((r,i)=>r===next[i]))return prev;
    learningRacesRef.current=next;
    return next;
  },[validHistory,learningOn,scheduledStart,raceDate,activeSavedRaceId,predictionBuild]);
  const abVerification = useMemo(() => analysisOpen ? abSummary(savedRaces) : {count:0,a:0,b:0}, [savedRaces,analysisOpen]);
  const persist = async (nextRaces: any[], statePatch: any = {}, options: any = {}) => {
    if (!storageReadyRef.current) throw new Error('保存データを読み込み中です。完了してから保存してください');
    const state = { ...live.current.state, ...statePatch };
    if (new Set(nextRaces.map(r => r.id)).size !== nextRaces.length) throw new Error('保存IDの重複を検出しました');
    const nextIds = new Set(nextRaces.map(r=>r.id));
    if (live.current.savedRaces.some((r: any) => !nextIds.has(r.id))) throw new Error('既存レースを消す保存はできません');
    if (options?.deferWrite) {
      // 一括読み込みの途中：メモリ上の保存だけ進め、全件アーカイブの
      // 圧縮・書き込みは数レースごと／終了時の flushDeferredPersist にまとめる。
      // 計算に使う savedRaces の中身は従来と同一で、印には影響しない。
      // 保存再開対応(2026-12-25): ただし計算済みレースは1件ずつ
      // ジャーナルへ小さく書き留める。途中でタブが落ちても、再起動時に
      // 復元できる（全件書き込み成功時にジャーナルは消す）。
      const planned = planJournalWrites(live.current.savedRaces || [], nextRaces, journaled.current);
      const byId = new Map<string,any>();
      for (const r of [...pendingJournal.current, ...planned]) byId.set(r.id, r);
      const writes = [...byId.values()];
      live.current = { state, savedRaces: nextRaces };
      deferredPersist.current = true;
      if (writes.length) {
        const ids = [...journalIds.current];
        const values: any = {};
        for (const r of writes) {
          values[journalKey(r.id)] = JSON.stringify(packArchiveRecord(r));
          if (!ids.includes(r.id)) ids.push(r.id);
        }
        values[JOURNAL_INDEX_KEY] = JSON.stringify(ids);
        try {
          await window.storage.setMany(values);
        } catch (e) {
          pendingJournal.current = writes;
          throw e;
        }
        journalIds.current = ids;
        pendingJournal.current = [];
        for (const r of writes) journaled.current.set(r.id, r);
      }
      return;
    }
    // 続き保存修正(2026-12-25): ジャーナルに書いたレースが書き込み対象に
    // 入っていない場合でも、アーカイブへ必ず含めてからジャーナルを消す。
    // （live の巻き戻り等で対象から漏れても、計算済みレースを失わない）
    if (journaled.current.size || pendingJournal.current.length) {
      const merged = mergeJournalRecords(nextRaces, [...journaled.current.values(), ...pendingJournal.current]);
      if (merged.restored > 0) nextRaces = merged.records;
    }
    const revision = storageRevision.current;
    // 保存安定化2(2026-12-29): 全件アーカイブの再圧縮をやめ、変更があった
    // バケット（256分割）だけを1つずつ順番に圧縮・書き込みする。
    // バケットを先に書き、snapshot（並び順orderIds入り）を最後に書くため、
    // 途中で落ちても旧snapshot＋旧アーカイブ／ジャーナルから復元できる。
    // 旧アーカイブ nar-saved-races は消さずに残す。
    const plan = planArchiveChunkWrites(archiveWritten.current, nextRaces, archiveMigrated.current);
    for (const [bucket, rows] of plan.bucketsToWrite) {
      const encoded = await encodeArchive(rows);
      await window.storage.setMany({ [archiveBucketKey(bucket)]: encoded });
      // バケットごとに息継ぎし、画面ブロックとメモリピークを避ける。
      await new Promise(resolve=>setTimeout(resolve,0));
    }
    const snapshot = { schemaVersion: 3, revision: revision+1, updatedAt: new Date().toISOString(), state, archiveKey:'nar-saved-races', archiveBuckets: ARCHIVE_BUCKET_COUNT, orderIds: plan.orderIds };
    const values:any = { [SNAPSHOT_KEY]: JSON.stringify(snapshot), 'nar-tool-state': JSON.stringify(state) };
    if (migrationBackup.current) values['nar-v11-migration-info'] = JSON.stringify(migrationBackup.current);
    await window.storage.setMany(values, revision);
    archiveMigrated.current = true;
    migrationBackup.current = null;
    archiveWritten.current = nextRaces;
    storageRevision.current = revision+1;
    live.current = { state, savedRaces: nextRaces };
    deferredPersist.current = false;
    // 全件書き込みが成功したら途中経過ジャーナルは不要。消去に失敗しても
    // 次回の全件書き込みで再試行する（復元時は updatedAt の新しい方を
    // 残すため、古いジャーナルで上書きされることはない）。
    if (journalIds.current.length || pendingJournal.current.length) {
      const ids = journalIds.current;
      pendingJournal.current = [];
      journaled.current.clear();
      try {
        await window.storage.deleteMany([...ids.map((id) => journalKey(id)), JOURNAL_INDEX_KEY]);
        journalIds.current = [];
      } catch { /* 次回の全件書き込みで消去を再試行する */ }
    }
  };

  // 遅延させた保存を実際にストレージへ書く。未保存が無ければ何もしない。
  // 失敗してもメモリ上のレースは保持され、deferredPersist が残るため
  // 自動保存が再試行する（archiveWritten は成功時にだけ進む）。
  const flushDeferredPersist = async (): Promise<{ok:boolean;error?:string}> => {
    if (!deferredPersist.current) return { ok:true };
    if (committing.current) return { ok:false, error:'別の保存処理中です。完了後に再試行してください' };
    committing.current = true;
    try {
      await persist(live.current.savedRaces);
      return { ok:true };
    } catch (e) {
      return { ok:false, error:e instanceof Error ? e.message : '保存に失敗しました' };
    } finally { committing.current = false; }
  };

  // ---- 永続化 ----
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const canonical = { value:(await window.storage.getMany([SNAPSHOT_KEY]))[SNAPSHOT_KEY] };
        if (cancelled) return;
        const archive = canonical.value ? JSON.parse(canonical.value) : null;
        if (archive && (![1,2,3].includes(archive.schemaVersion) || !archive.state || (archive.schemaVersion===1 && !Array.isArray(archive.savedRaces)) || (archive.schemaVersion>=2 && archive.archiveKey!=='nar-saved-races'))) throw new Error('一括保存データの形式が不正です');
        storageRevision.current = Number(archive?.revision || 0);
        // 起動高速化: まず小さい現在の状態だけ復元して画面を出す。数十MBの
        // 保存レース文字列の読出と展開は、その後ろで背景処理として行う。
        const restoredState = archive?.state || await (async()=>{
          const stored = await window.storage.getMany(['nar-tool-state']);
          return stored['nar-tool-state'] ? JSON.parse(stored['nar-tool-state']) : null;
        })();
        if (restoredState) {
          const data = restoredState;
          if (data.raceName !== undefined) setRaceName(data.raceName);
          if (data.raceNo !== undefined) setRaceNo(String(data.raceNo));
          if (data.track) setTrack(data.track);
          setSurface("ダート");
          if (data.distance !== undefined) setDistance(data.distance);
          if (data.going) setGoing(data.going);
          setRaceClass(data.raceClass||"");
          setPaceType(data.engineVersion===12 ? (data.paceType||'AUTO') : 'AUTO');
          setRaceDate(data.raceDate||'');setStartTime(data.startTime||'');setSourceName(data.sourceName||'');setSourceRaceId(data.sourceRaceId||'');setGomaAxis(normalizeGomaAxis(data.gomaAxis));setMarketOn(data.engineVersion===12&&!!data.marketOn);
          if (data.learningOn !== undefined) setLearningOn(data.learningOn);
          if (data.learned) setLearned((prev) => ({ ...prev, ...data.learned }));
          if (data.historyCount !== undefined) setHistoryCount(data.historyCount);
          if (Array.isArray(data.learningHistory)) setLearningHistory(data.learningHistory);
          if (data.horses) setHorses(data.horses);
          if (data.scanText) setScanText(prev=>({...prev,...data.scanText}));
          if(data.batchInbox){try{prepareBatch(data.batchInbox);setBatchInbox(data.batchInbox);}catch{setBatchInbox(null);}}
          if (data.weights) setWeights(validWeights(data.weights) ? data.weights : { best: 15, avg5: 50, dist: 15, course: 20 });
          if (data.agariBonus !== undefined) setAgariBonus(data.agariBonus);
          if (data.oddsOn !== undefined) setOddsOn(data.oddsOn);
          if (data.decayScale !== undefined) setDecayScale(data.decayScale);
          if (data.oddsStrength !== undefined) setOddsStrength(data.oddsStrength);
        }
        if (cancelled) return;
        // ここで画面を表示する。保存レースが揃うまでヘッダーに読込中表示を出し、
        // 保存系の操作はstorageReadyが立つまで止める（印は読込完了後に確定）。
        setLoaded(true);
        // 保存安定化2(2026-12-29): 256分割アーカイブがあればバケットを
        // 1つずつ展開する（全件文字列を一度に持たない）。無ければ従来通り。
        let chunkItems: any[] | null = null;
        if (archive?.archiveBuckets) {
          const keys = Array.from({length: archive.archiveBuckets}, (_,b)=>archiveBucketKey(b));
          const bucketValues = await window.storage.getMany(keys);
          chunkItems = [];
          for (const key of keys) {
            const text = bucketValues[key];
            if (text) chunkItems.push(...await decodeArchive(text));
            await new Promise(resolve=>setTimeout(resolve,0));
          }
          chunkItems = orderArchiveRecords(chunkItems, archive.orderIds);
          archiveMigrated.current = true;
        }
        const saved = chunkItems ? { value: 'chunks' } : archive?.schemaVersion===1 ? { value: JSON.stringify(archive.savedRaces) } : { value:(await window.storage.getMany(['nar-saved-races']))['nar-saved-races'] };
        if (archive?.schemaVersion>=2 && !saved.value) throw new Error('保存レースが見つかりません。既存データを保護するため読込を中止しました');
        if (cancelled) return;
        let baseRecords: any[] = [];
        if (saved && saved.value) {
          const items = chunkItems ?? await decodeArchive(saved.value);
          if (cancelled) return;
          if (Array.isArray(items) && items.length) {
            // Preserve historical objects byte-for-byte in meaning; no silent factor migration.
            const normalized = items;
            if (!archive) migrationBackup.current = { createdAt:new Date().toISOString(), originalState:restoredState || {}, raceCount:items.length, archiveRetained:true };
            // v11.0 embedded the archive; migrate that authoritative copy once.
            archiveWritten.current = archive?.schemaVersion===1 ? null : normalized;
            // 整合性判定はここで1回だけ行い、validHistory側のキャッシュも温める
            // （従来は件数計算と表示用変換で全件判定を2回行っていた）。
            let learnedCount=0;
            for(const r of normalized){
              if(r.status!=='completed')continue;
              const view=resultIssues(r).length?null:predictionView(r);
              validHistoryCache.current.set(r,view);
              if(view&&r.learnedApplied)learnedCount++;
            }
            setHistoryCount(learnedCount);
            baseRecords = normalized;
            setSavedRaces(normalized);
            if((restoredState?.engineVersion||0)<12){const replay=replayLearning(normalized);setLearned(replay.learned);setLearningHistory(prev=>[...prev,{at:new Date().toISOString(),kind:'v12-replay',count:replay.count,values:replay.learned}]);}
          }
        } else {
          // First launch on a new origin (e.g. GitHub Pages): restore the bundled
          // seed backup (public/NAR-seed.json) without ever overwriting races already stored there.
          // The shipped seed is currently empty, so this is a no-op until real data is placed there.
          try {
            const backupUrl = new URL("NAR-seed.json", document.baseURI).toString();
            const res = await fetch(backupUrl, { cache: "no-store" });
            if (res.ok) {
              const backup = await res.json();
              if (backup?.type === "nar-ai-full-backup" && Array.isArray(backup.savedRaces) && backup.savedRaces.length) {
                const normalized = backup.savedRaces;
                baseRecords = normalized;
                setSavedRaces(normalized);

              }
            }
          } catch (e) {
            // The app remains usable even if the bundled migration backup is unavailable.
          }
        }
        // 保存再開対応(2026-12-25): 一括保存の途中で落ちていた場合、
        // ジャーナルに残った計算済みレースを復元する。復元分は自動保存の
        // 全件書き込みでアーカイブへ入り、ジャーナルは消える。
        try {
          const indexText = (await window.storage.getMany([JOURNAL_INDEX_KEY]))[JOURNAL_INDEX_KEY];
          const ids = parseJournalIndex(indexText);
          if (ids.length) {
            journalIds.current = ids;
            const values = await window.storage.getMany(ids.map((id) => journalKey(id)));
            const journalRecords: any[] = [];
            for (const id of ids) {
              const text = values[journalKey(id)];
              if (!text) continue;
              try {
                const parsed = JSON.parse(text);
                journalRecords.push(parsed?.format === 'nar-shared-record-v1' ? unpackArchiveRecord(parsed) : parsed);
              } catch { /* 壊れた1件は捨て、他は復元する */ }
            }
            if (!cancelled && journalRecords.length) {
              const merged = mergeJournalRecords(baseRecords, journalRecords);
              if (merged.restored > 0) {
                baseRecords = merged.records;
                setSavedRaces(merged.records);
                deferredPersist.current = true;
                setStatus(`前回保存途中のレース${merged.restored}件を復元しました`);
              }
            }
          }
        } catch { /* ジャーナル読込失敗時はアーカイブのみで起動する */ }
        storageReadyRef.current = true;
        setStorageReady(true);
        setArchiveState('ready');
      } catch (e) {
        setArchiveState('error');
        setStatus(`読込に失敗しました。既存データを保護するため保存を停止しています: ${e instanceof Error ? e.message : '保存領域エラー'}`);
      }
      if (!cancelled) setLoaded(true);
    })();
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    if (!loaded || !storageReady) return;
    let t: ReturnType<typeof setTimeout>;
    const run = () => {
      // 一括読み込み中は割り込まない（全件書き込みは分割保存に任せる）。
      // バッチ終了後に未保存が残っていれば、ここで再試行される。
      if (batchRunning.current) { t = setTimeout(run, 1000); return; }
      if (committing.current) return;
      committing.current = true;
      automaticSave.current = (async () => {
        try { await persist(live.current.savedRaces); }
        catch (e) { setStatus(`自動保存に失敗しました。入力と既存レースは保持しています。「レースを保存」で再試行できます: ${e instanceof Error ? e.message : '保存領域エラー'}`); }
        finally { committing.current = false; automaticSave.current = null; }
      })();
    };
    t = setTimeout(run, 400);
    return () => clearTimeout(t);
  }, [loaded, storageReady, raceName, raceNo, track, surface, distance, going, raceClass, paceType, learningOn, learned, historyCount, learningHistory, horses, weights, agariBonus, oddsOn, decayScale, oddsStrength, savedRaces, scanText, raceDate, startTime, sourceName, sourceRaceId, marketOn, revisionOf, batchInbox]);

  const flash = (msg) => {
    setStatus(msg);
    setTimeout(() => setStatus(""), 2000);
  };

  const isDeploymentUrl = typeof window !== "undefined" && /-projects\.vercel\.app$/i.test(window.location.hostname);

  const exportFullBackup = async () => {
    if(backupBusyRef.current)return;
    backupBusyRef.current=true;setBackupBusy(true);setBackupReady(null);setBackupMessage('全データのZIPを準備しています。');
    try {
      if(automaticSave.current)await automaticSave.current;
      if(committing.current)throw new Error('別の保存処理中です。完了後にもう一度押してください');
      if(!storageReady)throw new Error('保存データを正しく読み込めていないため、全データ保存は中止しました');
      const snapshot=live.current;
      const {createFullBackup}=await import('./fullBackup');
      const blob=await createFullBackup(snapshot.state,snapshot.savedRaces,(stage,n,total)=>{if(n%10===0||n===total)setBackupMessage(`全データZIP ${stage}中 ${n}/${total}レース。画面を閉じずにお待ちください。`);});
      setBackupReady({url:URL.createObjectURL(blob),name:`nar-ai-full-backup-${new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Tokyo'})}.zip`,count:snapshot.savedRaces.length,bytes:blob.size});
      setBackupMessage('ZIPの作成・内容検証が完了しました。下の「ZIPを端末に保存」を押してください。まだ端末への保存は完了していません。');
    } catch(e) {setBackupMessage(`全データ保存を完了できませんでした: ${e instanceof Error?e.message:'書き出しエラー'}。アプリ内のデータは変更していません。`);}
    finally {backupBusyRef.current=false;setBackupBusy(false);}
  };

  const importFullBackup = () => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "application/json,.json,application/zip,.zip";
    input.onchange = async () => {
      const file = input.files?.[0];
      if (!file) return;
      if(backupBusyRef.current){alert('バックアップ処理中です。完了後に再試行してください');return;}
      backupBusyRef.current=true;setBackupBusy(true);let ownsCommit=false;
      try {
          setBackupMessage('バックアップを読み込んでいます。');
          const {readFullBackup}=await import('./fullBackup');
          const data = await readFullBackup(file,(n,total)=>{if(n%10===0||n===total)setBackupMessage(`バックアップ読込中 ${n}/${total}レース`);});
          if (data?.type !== "nar-ai-full-backup" || !data?.state || !Array.isArray(data?.savedRaces)) {
            throw new Error("地方競馬AIの全データバックアップではありません");
          }
          if (automaticSave.current) await automaticSave.current;
          if (!storageReady || committing.current) throw new Error('保存処理中または保存領域が未準備です');
          committing.current = true;ownsCommit=true;
          const merged = mergeImport(live.current.savedRaces, data.savedRaces);
          const restoredCount = merged.filter((r:any)=>r.status==='completed' && r.learnedApplied && !resultIssues(r).length).length;
          const st = live.current.savedRaces.length ? { ...data.state, learned, historyCount:restoredCount, learningHistory } : { ...data.state, historyCount:restoredCount, learningHistory:[...(data.state.learningHistory||[]),{kind:'legacy-counter-import',at:new Date().toISOString(),reportedCount:data.state.historyCount,validatedProcessedCount:restoredCount}] };
          const replay=replayLearning(merged);st.learned=replay.learned;st.paceType=data.state.engineVersion===12?(data.state.paceType||'AUTO'):'AUTO';st.marketOn=data.state.engineVersion===12&&!!data.state.marketOn;st.engineVersion=12;
          st.learningHistory=[...(st.learningHistory||[]),{at:new Date().toISOString(),kind:'v12-import-replay',count:replay.count,values:replay.learned}];
          await persist(merged, st);
          if (st.raceName !== undefined) setRaceName(st.raceName);
          if (st.raceNo !== undefined) setRaceNo(String(st.raceNo));
          if (st.track) setTrack(st.track);
          setSurface("ダート");
          if (st.distance !== undefined) setDistance(st.distance);
          if (st.going) setGoing(st.going);
          setRaceClass(st.raceClass||"");
          setPaceType(st.engineVersion===12?(st.paceType||'AUTO'):'AUTO');
          setRaceDate(st.raceDate||'');setStartTime(st.startTime||'');setSourceName(st.sourceName||'');setSourceRaceId(st.sourceRaceId||'');setGomaAxis(normalizeGomaAxis(st.gomaAxis));setMarketOn(st.engineVersion===12&&!!st.marketOn);
          if (st.learningOn !== undefined) setLearningOn(st.learningOn);
          if (st.learned) setLearned((prev) => ({ ...prev, ...st.learned }));
          if (st.historyCount !== undefined) setHistoryCount(st.historyCount);
          if (Array.isArray(st.learningHistory)) setLearningHistory(st.learningHistory);
          if (Array.isArray(st.horses)) setHorses(st.horses);
          if (st.scanText) setScanText(prev=>({...prev,...st.scanText}));
          if(st.batchInbox){try{prepareBatch(st.batchInbox);setBatchInbox(st.batchInbox);}catch{setBatchInbox(null);}}else setBatchInbox(null);
          if (st.weights) setWeights(validWeights(st.weights) ? st.weights : { best: 15, avg5: 50, dist: 15, course: 20 });
          if (st.agariBonus !== undefined) setAgariBonus(st.agariBonus);
          if (st.oddsOn !== undefined) setOddsOn(st.oddsOn);
          if (st.decayScale !== undefined) setDecayScale(st.decayScale);
          if (st.oddsStrength !== undefined) setOddsStrength(st.oddsStrength);
          setSavedRaces(merged);
          setActiveSavedRaceId(null);
          setResultEntryMode(false);
          setSavedRacesOpen(true);
          const conflicts=data.savedRaces.filter(r=>live.current.savedRaces.some(x=>x.id===r.id&&JSON.stringify(x)!==JSON.stringify(r))).length;
          flash(`追加復元しました（${merged.length}レース・差異${conflicts}件は既存版を保持）`);
        } catch (e) {
          alert(`復元できませんでした: ${e instanceof Error ? e.message : "ファイル形式エラー"}`);
        } finally {if(ownsCommit)committing.current=false;backupBusyRef.current=false;setBackupBusy(false);setBackupMessage('');}
    };
    input.click();
  };

  // ---- 行操作 ----
  const addHorse = () => setHorses((h) => [...h, { ...emptyHorse(), umaban: h.length + 1 }]);
  const removeHorse = (id) => setHorses((h) => h.filter((x) => x.id !== id));
  const updateHorse = (id, field, value) =>
    setHorses((h) => h.map((x) => {
      if (x.id !== id) return x;
      const raw = Object.fromEntries(Object.entries(cleanInputs(x)).filter(([k])=>!k.startsWith('_') && k!=='predictedScore'));
      return { ...raw, factorSources:{...(x.factorSources||{}),[field]:'manual'}, [field]:value, ...(['trainingScore','training','trainingNote'].includes(field)?{trainingEvidence:undefined}:{}), ...(field==='mark'?{manualMark:value}:{}) };
    }));
  const updateTrainingGrade = (id, grade) =>
    setHorses((h) => h.map((x) => x.id === id ? { ...Object.fromEntries(Object.entries(cleanInputs(x)).filter(([k])=>!k.startsWith('_') && k!=='predictedScore')), factorSources:{...(x.factorSources||{}),trainingScore:'manual'}, training: grade, trainingScore: String(GRADE_TO_TRAINING_100[grade] ?? 70), trainingEvidence:undefined } : x));

  const autoCompleteCurrentHorses = () => {
    setHorses((prev) => prev.map((h) => autoCompleteHorseFactors(h, { track, surface, distance, raceClass })));
    flash("入力の出所を確認しました。欠損は未知として保持します");
  };
  const clearAll = () => {
    if (confirm("全ての出走馬データを削除します。よろしいですか？")) {
      setHorses([]);
      setActiveSavedRaceId(null);
      setResultEntryMode(false);
    }
  };

  const clearAllScanText = () => {
    setScanText({ race: "", standard: "", recent: "", form: "", pace: "", comment: "", training: "" });
    setBulkText("");
    setExportText("");
    flash("テキスト入力欄をすべてクリアしました");
  };

  // ---- 一括貼り付け ----
  // 想定列順(1頭16項目): 馬番,予想印,馬名,全体,スタート,追走,上がり,5走平均,距離,コース,3走,2走,前走,性齢,斤量,騎手
  const COLS = 16;
  const HEADER_TOKENS = new Set(["馬番", "予想印", "馬名", "全体", "スタート", "追走", "上がり", "5走平均", "距離", "コース", "3走", "2走", "前走", "性齢", "斤量", "騎手", "切替", "最高", "近走成績", "5走", "平均", "オッズ", "人気"]);
  const SEXAGE_RE = /^(牡|牝|セ)\d{1,2}$/;
  const UMABAN_RE = /^\d{1,2}$/;
  const WEIGHT_RE = /^\d{2}(\.\d)?$/;

  const runBulkImport = () => {
    // コピー元サイトによって改行・タブ・複数スペースなど区切りが不定になるため、
    // 空白系文字を全て区切りとみなしトークン化する（行単位には依存しない）。
    const tokens = bulkText
      .split(/[\t\n\r\u3000]+|\s{1,}/)
      .map((t) => t.trim())
      .filter((t) => t !== "" && !HEADER_TOKENS.has(t));

    if (tokens.length < 10) {
      flash("解析できるデータが見つかりませんでした");
      return;
    }

    // 「牡4」「牝5」「セ6」等の性齢表記を目印(アンカー)にして、その前後から各項目を組み立てる。
    // 途中に余計な語（見出しや無関係な文章）が紛れ込んでも、固定列区切りと違って
    // 後続の馬まで連鎖的にズレない。性齢の直後は 斤量,騎手 、その後に任意で オッズ,人気 が続く形式にも対応。
    const ODDS_RE = /^\d{1,4}(\.\d)?$/;
    const NINKI_RE = /^\d{1,2}$/;
    const parsed = [];
    const usedAnchors = new Set();
    for (let i = 0; i < tokens.length; i++) {
      if (!SEXAGE_RE.test(tokens[i])) continue;
      if (i < 10 || i + 2 >= tokens.length + 1) continue;
      const idxTokens = tokens.slice(i - 10, i); // best..r1 (10項目)
      const name = tokens[i - 11];
      const mark = tokens[i - 12];
      const umaban = tokens[i - 13];
      const weight = tokens[i + 1];
      const jockey = tokens[i + 2] ?? "";
      if (idxTokens.length !== 10 || !isUsableHorseName(name)) continue;
      if (!umaban || !UMABAN_RE.test(umaban)) continue;
      if (!weight || !WEIGHT_RE.test(weight)) continue;
      const [best, start, oikake, agari, avg5, dist, course, r3, r2, r1] = idxTokens;
      // オッズ・人気（任意）: 次の馬のアンカー位置より手前にある場合のみ採用
      const nextUmabanTok = tokens[i + 4];
      let odds = "", ninki = "";
      if (tokens[i + 3] !== undefined && ODDS_RE.test(tokens[i + 3]) && !SEXAGE_RE.test(tokens[i + 3])) {
        odds = tokens[i + 3];
        if (tokens[i + 4] !== undefined && NINKI_RE.test(tokens[i + 4])) {
          ninki = tokens[i + 4];
        }
      }
      parsed.push({
        ...emptyHorse(),
        umaban,
        mark: mark && mark !== "--" && mark !== "ー" ? mark : "",
        name,
        best, start, oikake, agari, avg5, dist, course, r3, r2, r1,
        sex: tokens[i],
        weight,
        jockey,
        odds,
        ninki,
      });
      usedAnchors.add(i);
    }

    // アンカー方式で何も拾えなかった場合は、フォールバックとして16個ずつの固定区切りを試す
    if (parsed.length === 0) {
      for (let i = 0; i + COLS <= tokens.length; i += COLS) {
        const chunk = tokens.slice(i, i + COLS);
        const [umaban, mark, name, best, start, oikake, agari, avg5, dist, course, r3, r2, r1, sex, weight, jockey] = chunk;
        parsed.push({
          ...emptyHorse(),
          umaban: umaban ?? "",
          mark: mark && mark !== "--" && mark !== "ー" ? mark : "",
          name: name ?? "",
          best, start, oikake, agari, avg5, dist, course, r3, r2, r1,
          sex: sex ?? "",
          weight: weight ?? "",
          jockey: jockey ?? "",
        });
      }
    }

    if (parsed.length === 0) {
      flash("解析できる行がありませんでした。列の並び順を確認してください");
      return;
    }
    // 馬番の重複や桁崩れがないか軽くチェックして順に並べる
    parsed.sort((a, b) => Number(a.umaban || 0) - Number(b.umaban || 0));
    setActiveSavedRaceId(null); setResultEntryMode(false);
    setHorses(parsed.map((h) => autoCompleteHorseFactors(h, { track, surface, distance, raceClass })));
    setBulkText("");
    setImportOpen(false);
    flash(`${parsed.length}頭を取り込みました`);
  };

  // ---- テキスト一括入力 ----
  const SCAN_TYPES = [
    ["race", "出馬表", "馬番・馬名・性齢・斤量・騎手・オッズ・人気"],
    ["pace", "AI展開予測", "コース情報・ペース・推定タイム・各馬予測タイム"],
    ["form", "出馬表（詳細）", "脚質・通過順・休養・騎手変更・同場同距離実績を自動判定"],
    ["standard", "タイム指数（標準）", "全体最高・5走平均・距離・コース・3走・2走・前走"],
    ["recent", "タイム指数（近5走）", "会場・距離・ペース・指数（同場同距離を最重視）"],
    ["training", "調教評価", "南関・門別・園田のみ任意。空欄でも予想可能"],
    ["comment", "厩舎コメント", "南関・門別・園田のみ任意。空欄でも予想可能"],
  ];

  const selectScanFile = (type, file) => {
    if (!file) return;
    setScanFiles((v) => ({ ...v, [type]: file }));
    const url = URL.createObjectURL(file);
    setScanPreview((v) => ({ ...v, [type]: url }));
  };

  const loadTesseract = async () => {
    if (window.Tesseract) return window.Tesseract;
    await new Promise((resolve, reject) => {
      const old = document.querySelector('script[data-jra-ocr="1"]');
      if (old) {
        old.addEventListener("load", resolve, { once: true });
        old.addEventListener("error", reject, { once: true });
        return;
      }
      const script = document.createElement("script");
      script.src = "https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js";
      script.async = true;
      script.dataset.jraOcr = "1";
      script.onload = resolve;
      script.onerror = () => reject(new Error("OCRライブラリを読み込めませんでした"));
      document.head.appendChild(script);
    });
    return window.Tesseract;
  };

  const normalizeOcr = (text) => String(text || "")
    .replace(/[｜|]/g, " ")
    .replace(/[‐‑–—]/g, "-")
    .replace(/\r/g, "")
    .replace(/[ ]{2,}/g, " ");

  const isUsableHorseName = (value) => {
    const v = String(value || "").trim();
    if (!v) return false;
    if (/^(?:--|－|-|ー|―|未|不明|null|undefined)$/i.test(v)) return false;
    if (/^[-－ー―]+$/.test(v)) return false;
    return /[ァ-ヶー一-龠A-Za-z0-9]/.test(v);
  };

  const findHorse = (name, list) => {
    if (!isUsableHorseName(name)) return null;
    const clean = String(name || "").replace(/[\s・･]/g, "");
    if (!clean) return null;
    return list.find((h) => {
      const hn = String(h.name || "").replace(/[\s・･]/g, "");
      return hn && (hn === clean || hn.includes(clean) || clean.includes(hn));
    }) || null;
  };

  const parseRaceText = (text, baseList) => {
    const lines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((x) => x.replace(/[\t\u3000]+/g, " ").replace(/ {2,}/g, " ").trim())
      .filter(Boolean);
    const list = baseList.map((h) => ({ ...h }));

    const isHorseNumber = (line) => /^\d{1,2}$/.test(line) && Number(line) >= 1 && Number(line) <= 18;
    const isHorseName = (line) => isUsableHorseName(line)
      && /^[ァ-ヶー一-龠A-Za-z0-9・･ー]{2,30}$/.test(line)
      && !/(人気|データベース|芝|ダート|良|稍|重|不良)/.test(line);

    for (let i = 0; i < lines.length; i += 1) {
      if (!isHorseNumber(lines[i])) continue;
      const umaban = lines[i];
      // 実データは「馬番 → -- / 取消 / 除外 → 馬名」の順になる。
      // 馬番直後を馬名と決め打ちせず、次の6行から最初の有効な馬名を探す。
      let nameIdx = -1;
      for (let k = i + 1; k <= Math.min(i + 6, lines.length - 1); k += 1) {
        if (isHorseName(lines[k]) && !/^(?:取消|除外)$/.test(lines[k])) { nameIdx = k; break; }
      }
      if (nameIdx < 0) continue;
      const name = lines[nameIdx];
      const statusText = lines.slice(i + 1, nameIdx + 1).join(" ");
      const info = lines[nameIdx + 1] || "";
      const oddsLine = lines[nameIdx + 2] || "";
      const bodyLine = lines[nameIdx + 3] || "";
      const changeLine = lines[nameIdx + 4] || "";

      let h = list.find((x) => String(x.umaban) === umaban) || findHorse(name, list);
      if (!h) { h = { ...emptyHorse(), umaban, name }; list.push(h); }
      h.umaban = umaban;
      h.name = name;
      h.raceStatus = /取消/.test(statusText) ? "取消" : /除外/.test(statusText) ? "除外" : "";

      const sex = info.match(/(牡|牝|セ)\s*(\d{1,2})/);
      if (sex) h.sex = `${sex[1]}${sex[2]}`;

      const weight = info.match(/([45]\d(?:\.\d)?)\s*$/);
      if (weight) h.weight = weight[1];

      const dbMarker = "のデータベース";
      const dbPos = info.indexOf(dbMarker);
      const jockeyPart = (dbPos >= 0 ? info.slice(dbPos + dbMarker.length) : info)
        .replace(/^(?:牡|牝|セ)\d+\s*/, "")
        .replace(/([45]\d(?:\.\d)?)\s*$/, "")
        .trim();
      if (jockeyPart) h.jockey = jockeyPart.replace(/^[☆◇▲△★]/, "").trim();

      const oddsPop = `${oddsLine} ${bodyLine}`.match(/(\d{1,3}(?:\.\d+)?)\s+(\d{1,2})人気/);
      if (oddsPop) { h.odds = oddsPop[1]; h.ninki = oddsPop[2]; }
      else {
        const odds = oddsLine.match(/^\d{1,3}(?:\.\d+)?$/);
        const pop = oddsLine.match(/(\d{1,2})人気/) || bodyLine.match(/(\d{1,2})人気/);
        if (odds) h.odds = odds[0];
        if (pop) h.ninki = pop[1];
      }

      // 「524(+4)」「524kg(+4)」「馬体重 524(+4)」などを許容し、保存するのは増減値だけ。
      const bodyText = `${info} ${oddsLine} ${bodyLine} ${changeLine}`;
      const bodyChangeMatch = bodyText.match(/(?:馬体重\s*)?\d{3}\s*kg?\s*\(([+-]?\d+)\)/i)
        || bodyText.match(/\b\d{3}\s*\(([+-]?\d+)\)/);
      const signedChange = bodyChangeMatch?.[1];
      if (signedChange !== undefined) h.bodyChange = Number(signedChange) > 0 ? `+${Number(signedChange)}` : String(Number(signedChange));
      else {
        const standaloneChange = bodyText.match(/(?:馬体重|増減)[^+\-0-9]*([+\-]\d{1,2})/);
        if (standaloneChange) h.bodyChange = standaloneChange[1];
      }
    }
    return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99)).map((h)=>autoCompleteHorseFactors(h, { track, surface, distance, raceClass }));
  };

  const parseIndexText = (text, baseList, recentMode = false) => {
    const lines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((x) => x.replace(/[\t\u3000]+/g, " ").replace(/ {2,}/g, " ").trim())
      .filter(Boolean);
    const list = baseList.map((h) => ({ ...h }));
    const ensureHorse = (umaban, name) => {
      const safeName = isUsableHorseName(name) ? String(name).trim() : "";
      let h = list.find((x) => String(x.umaban) === String(umaban)) || findHorse(safeName, list);
      if (!h) { h = { ...emptyHorse(), umaban: String(umaban), name: safeName }; list.push(h); }
      h.umaban = String(umaban);
      if (safeName) h.name = safeName;
      else if (!isUsableHorseName(h.name)) h.name = "";
      return h;
    };
    const clean = (v) => String(v ?? "").replace(/\*/g, "");

    if (!recentMode) {
      // 標準テンプレ（地方競馬）
      // 馬番 / 馬名 / 最高 / 5走平均 / 距離 / コース / 3走 / 2走 / 前走 / 性齢 / 斤量 / 騎手 / オッズ / 人気
      // 例: 1 トウキョーバサラ 35 22 39 40 29 27 15 牝5 51.0 杉山海波 14.4 5
      // 「10*」の * や負数も許容。ヘッダーや「--」が混ざっても無視する。
      const directRowRe = /^(\d{1,2})\s+(?:--\s+|－\s+|-\s+)?([^\s]+)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+(-?\d+(?:\.\d+)?\*?)\s+((?:牡|牝|セ)\d{1,2})\s+([0-9]+(?:\.[0-9]+)?)\s+(.+?)\s+([0-9]+(?:\.[0-9]+)?)\s+(\d{1,2})$/;
      const directlyParsed = new Set();
      for (const line of lines) {
        const m = line.match(directRowRe);
        if (!m) continue;
        const [, umaban, name, best, avg5, dist, course, r3, r2, r1, sex, weight, jockey, odds, ninki] = m;
        const h = ensureHorse(umaban, name);
        h.best = clean(best);
        h.avg5 = clean(avg5);
        h.dist = clean(dist);
        h.course = clean(course);
        h.r3 = clean(r3);
        h.r2 = clean(r2);
        h.r1 = clean(r1);
        h.sex = sex || h.sex;
        h.weight = weight || h.weight;
        h.jockey = String(jockey || "").replace(/^[☆◇▲△★]/, "").trim() || h.jockey;
        h.odds = odds || h.odds;
        h.ninki = ninki || h.ninki;
        directlyParsed.add(umaban);
      }

      // 改行崩れした旧形式（馬番だけの行→次行にデータ）にも対応する。
      const candidates = [];
      for (let i = 0; i < lines.length; i += 1) {
        const line = lines[i];
        if (/^\d{1,2}$/.test(line)) {
          // サイトコピーでは「馬番 → -- → 馬名+指数...」の3行になることがある。
          let j = i + 1;
          while (j < lines.length && /^(?:--|－|-)$/.test(lines[j])) j += 1;
          if (lines[j]) candidates.push(`${line} ${lines[j]}`);
        }
        if (/^\d{1,2}\s+/.test(line)) candidates.push(line.replace(/^([0-9]{1,2})\s+(?:--|－|-)\s+/, "$1 "));
      }
      const seen = new Set();
      for (const row of candidates) {
        const cols = row.split(/\s+/);
        const umaban = cols[0];
        if (!/^\d{1,2}$/.test(umaban) || seen.has(umaban) || directlyParsed.has(umaban)) continue;
        const sexIdx = cols.findIndex((v, idx) => idx > 2 && /^(牡|牝|セ)\d{1,2}$/.test(v));
        if (sexIdx < 5) continue;
        const name = cols[1];
        if (!isUsableHorseName(name) || /^[-+]?\d/.test(name)) continue;
        const values = cols.slice(2, sexIdx);
        if (values.length < 4) continue;
        const h = ensureHorse(umaban, name);
        // 地方競馬の標準テンプレは7指数: 全体最高 / 5走平均 / 距離 / コース / 3走 / 2走 / 前走
        h.best = clean(values[0] ?? "");
        h.avg5 = clean(values[1] ?? "");
        h.dist = clean(values[2] ?? "");
        h.course = clean(values[3] ?? "");
        h.r3 = clean(values[4] ?? "");
        h.r2 = clean(values[5] ?? "");
        h.r1 = clean(values[6] ?? "");
        h.sex = cols[sexIdx] || h.sex;
        h.weight = cols[sexIdx + 1] || h.weight;
        // 騎手名に空白が入るケースは少ないため、末尾2列（オッズ/人気）から逆算する。
        const tail = cols.slice(sexIdx + 2);
        if (tail.length >= 3) {
          h.odds = tail[tail.length - 2] || h.odds;
          h.ninki = tail[tail.length - 1] || h.ninki;
          h.jockey = tail.slice(0, -2).join(" ").replace(/^[☆◇▲△★]/, "") || h.jockey;
        }
        seen.add(umaban);
      }
      return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99)).map((h)=>autoCompleteHorseFactors(h, { track, surface: "ダート", distance, raceClass: "" }));
    }

    // 近5走テンプレを馬ごとのブロックに分割する。
    // 例: 大井ダ1200 H 35 (-12) / 東京ダ1200 M 52 (-6)
    const headers = [];
    for (let i = 0; i < lines.length; i += 1) {
      const m = lines[i].match(/^(\d{1,2})\s+([^\s].*)$/);
      if (!m) continue;
      const n = Number(m[1]);
      if (n < 1 || n > 18) continue;
      const name = m[2].split(/\s+/)[0];
      if (!isUsableHorseName(name)) continue;
      if (/^(?:大井|船橋|川崎|浦和|門別|園田|姫路|高知|佐賀|名古屋|笠松|金沢|盛岡|水沢|帯広|東京|中山|京都|阪神|中京|新潟|福島|小倉|札幌|函館)(?:ダ|芝)/.test(name)) continue;
      headers.push({ i, umaban: m[1], name });
    }
    // 馬番と馬名が別行の形式を拾う。実データの「馬番 → -- → 馬名」に対応。
    for (let i = 0; i < lines.length - 1; i += 1) {
      if (!/^\d{1,2}$/.test(lines[i])) continue;
      const n = Number(lines[i]); if (n < 1 || n > 18) continue;
      let nameIdx = -1;
      for (let k = i + 1; k <= Math.min(i + 5, lines.length - 1); k += 1) {
        const cand = lines[k].split(/\s+/)[0];
        if (/^(?:--|－|-|取消|除外)$/.test(cand)) continue;
        if (isUsableHorseName(cand) && !/^\d/.test(cand)) { nameIdx = k; break; }
      }
      if (nameIdx < 0) continue;
      const sepName = lines[nameIdx].split(/\s+/)[0];
      if (!headers.some((x)=>x.i===i)) headers.push({ i, umaban: lines[i], name: sepName, separate: true, nameOffset: nameIdx-i });
    }
    headers.sort((a,b)=>a.i-b.i);

    for (let hi = 0; hi < headers.length; hi += 1) {
      const head = headers[hi];
      const end = hi + 1 < headers.length ? headers[hi+1].i : lines.length;
      const from = head.i + (head.separate ? Number(head.nameOffset || 1) + 1 : 1);
      const block = lines.slice(from, end);
      const joined = block.join(" ");
      const h = ensureHorse(head.umaban, head.name);

      // Read slots rather than compressing all numeric matches. Annual best is a separate column.
      const runs = [];
      const runRe = /^([一-龠ヶァ-ヴー]+?)(ダ|芝)(\d{3,4})\s*([SMH])\s*(-?\d+(?:\.\d+)?)\s*\(([-+]?\d+(?:\.\d+)?)\)$/;
      for(let bi=0;bi<block.length;bi++) {
        const line=block[bi];
        if(/^[-－]$/.test(line)){runs.push({index:null,missing:true});continue;}
        let m=line.match(runRe);
        if(!m && /^([一-龠ヶァ-ヴー]+?)(ダ|芝)(\d{3,4})$/.test(line)) {
          m=`${line} ${block[bi+1]||''}`.match(runRe);if(m)bi++;
        }
        if(m)runs.push({track:normalizeTrackName(m[1]),surface:m[2]==='芝'?'芝':'ダート',distance:normalizeDistanceValue(m[3]),pace:m[4],index:Number(m[5]),adjustment:Number(m[6]),source:JRA_TRACKS.includes(m[1])?'JRA':'NAR'});
      }
      const includesBest=!joined.includes('年間最高除外') && (/過去1年/.test(String(text)) || runs.length===6);
      const slots=(includesBest?runs.slice(1):runs).slice(-5);
      h.recentRuns=slots.reverse();
      ['r1','r2','r3'].forEach((key,i)=>{h[key]=Number.isFinite(h.recentRuns[i]?.index)?String(h.recentRuns[i].index):'';});
      const summary = joined.match(/(?:^|\s)(-?\d+(?:\.\d+)?\*?)\s+(\d+(?:\.\d+)?)\s+(\d{1,2})\s*$/);
      if (summary) {
        h.avg5 = clean(summary[1]) || h.avg5;
        h.odds = summary[2] || h.odds;
        h.ninki = summary[3] || h.ninki;
      } else if (runs.length) {
        const vals = slots.filter(r=>Number.isFinite(r.index)).map(r=>r.index);
        h.avg5 = vals.length?String(Math.round((vals.reduce((a,b)=>a+b,0)/vals.length)*10)/10):'';
      }
    }
    return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99)).map((h)=>autoCompleteHorseFactors(h, { track, surface: "ダート", distance, raceClass: "" }));
  };

  const commentScore = (comment) => {
    let score = 50;
    const plusStrong = ["抜群", "絶好", "大幅良化", "上積み十分", "好気配", "期待", "勝ち負け", "自信"];
    const plus = ["良化", "前進", "上向", "順調", "問題ない", "合いそう", "対応", "楽しみ", "適性"];
    const minusStrong = ["厳しい", "不安", "物足りない", "状態一息", "良化途上", "使ってから"];
    const minus = ["課題", "遅れ", "モタれる", "半信半疑", "どこまで", "割引", "重い"];
    plusStrong.forEach((w)=>{ if(comment.includes(w)) score += 7; });
    plus.forEach((w)=>{ if(comment.includes(w)) score += 3; });
    minusStrong.forEach((w)=>{ if(comment.includes(w)) score -= 7; });
    minus.forEach((w)=>{ if(comment.includes(w)) score -= 3; });
    return clamp(score, 25, 80);
  };

  const parseCommentText = (text, baseList, inputContext = {track,surface,distance,raceClass}) => {
    const {track,surface,distance,raceClass} = inputContext;
    const lines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((x)=>x.replace(/[\t\u3000]+/g," ").replace(/ {2,}/g," ").trim())
      .filter(Boolean);
    const list = baseList.map((h)=>({ ...h }));
    const headerRe = /^(\d{1,2})\s+([ァ-ヶー一-龠A-Za-z0-9・･ー]{2,30})$/;
    for (let i=0;i<lines.length;i++) {
      const m = lines[i].match(headerRe);
      if (!m) continue;
      const h = list.find((x)=>String(x.umaban)===m[1]) || findHorse(m[2], list);
      if (!h) continue;
      const chunks = [];
      for (let j=i+1;j<lines.length;j++) {
        if (headerRe.test(lines[j])) break;
        if (/^\d{1,2}$/.test(lines[j])) continue; // 枠番だけの行
        chunks.push(lines[j]);
      }
      h.comment = chunks.join(" ").replace(/^[◎○▲△×]\s*/, "");
      
    }
    return list.map((h)=>autoCompleteHorseFactors(h, { track, surface, distance, raceClass }));
  };


  const parseTrainingText = (text, baseList, inputContext = {track,surface,distance,raceClass}) => {
    const {track,surface,distance,raceClass} = inputContext;
    const rawLines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((line) => line.replace(/[\t\u3000]+/g, " ").replace(/ {2,}/g, " ").trim())
      .filter(Boolean);
    const list = baseList.map((h)=>({ ...h }));

    // 競馬ブック等の「馬番 馬名 短評 矢印」を各馬ブロックの先頭として扱う。
    // 直前に枠番だけの行（例: 8）があっても無視し、馬番付きの見出し行から次の見出し直前までを1頭分にまとめる。
    const headerRe = /^(\d{1,2})\s+([ァ-ヶー一-龠A-Za-z0-9・･]+)\s+(.+?)\s*([↗↘→↑↓])$/;
    const blocks = [];
    let current = null;
    for (const line of rawLines) {
      const m = line.match(headerRe);
      if (m && Number(m[1]) >= 1 && Number(m[1]) <= 18) {
        if (current) blocks.push(current);
        current = { umaban: m[1], name: m[2], summary: m[3], arrow: m[4], lines: [] };
        continue;
      }
      if (current) current.lines.push(line);
    }
    if (current) blocks.push(current);

    const scoreBlock = trainingAssessment;

    let applied = 0;
    for (const block of blocks) {
      const horse = list.find((h)=>String(h.umaban)===block.umaban) || findHorse(block.name, list);
      if (!horse) continue;
      const evaluated = scoreBlock(block);
      horse.training = evaluated.grade;
      horse.trainingScore = String(evaluated.numeric);
      horse.trainingEvidence = evaluated;
      horse.trainingNote = [`${block.summary} ${block.arrow}`.trim(), ...block.lines].join("\n");
      applied += 1;
    }

    // 従来の「馬番 馬名 A」「◎/○/▲/△/×」形式も引き続き対応。
    if (applied === 0) {
      const normalizeGrade = (raw) => {
        const value = String(raw || "").trim().toUpperCase();
        if (["S","A","B","C","D"].includes(value)) return value;
        if (["◎","抜群","絶好","非常に良い"].some((x)=>value.includes(x))) return "S";
        if (["○","良好","好調","上々","動き良い"].some((x)=>value.includes(x))) return "A";
        if (["▲","順調","まずまず","平行線","普通"].some((x)=>value.includes(x))) return "B";
        if (["△","一息","やや重い","物足りない"].some((x)=>value.includes(x))) return "C";
        if (["×","不振","重い","遅れ","低調"].some((x)=>value.includes(x))) return "D";
        return "";
      };
      for (const line of rawLines) {
        const gradeMatch = line.match(/(?:^|[\s:：,、|｜])([SABCD])(?:$|[\s:：,、|｜])/i)
          || line.match(/(◎|○|▲|△|×|抜群|絶好|非常に良い|良好|好調|上々|動き良い|順調|まずまず|平行線|普通|一息|やや重い|物足りない|不振|重い|遅れ|低調)/);
        const grade = normalizeGrade(gradeMatch?.[1]);
        if (!grade) continue;
        const numberMatch = line.match(/^\s*(\d{1,2})(?:\s|番|枠)/);
        let horse = numberMatch ? list.find((h)=>String(h.umaban)===numberMatch[1]) : null;
        if (!horse) {
          const nameCandidates = line.match(/[ァ-ヶー一-龠A-Za-z0-9・･]{2,24}/g) || [];
          for (const candidate of nameCandidates) {
            if (["S","A","B","C","D"].includes(candidate.toUpperCase())) continue;
            horse = findHorse(candidate, list);
            if (horse) break;
          }
        }
        if (horse) { horse.training = grade; horse.trainingScore = String(GRADE_TO_TRAINING_100[grade] ?? 70); }
      }
    }
    return list.map((h)=>autoCompleteHorseFactors(h, { track, surface, distance, raceClass }));
  };

  const parseFormText = (text, baseList, inputContext = {track,surface,distance,raceClass}) => {
    const {track,surface,distance,raceClass} = inputContext;
    const rawLines = String(text || "")
      .replace(/\r/g, "")
      .split("\n")
      .map((x) => x.replace(/[\t\u3000]+/g, " ").replace(/ {2,}/g, " ").trim())
      .filter(Boolean);
    const list = baseList.map((h) => ({ ...h }));

    const starts = [];
    for (let i = 0; i < rawLines.length - 1; i += 1) {
      if (!/^\d{1,2}$/.test(rawLines[i])) continue;
      const n = Number(rawLines[i]); if (n < 1 || n > 18) continue;
      const expected = list.find((h) => String(h.umaban) === String(n));
      if (!expected?.name) continue;
      // 詳細出馬表はサイト側の見出しや印が馬番と馬名の間に入ることがある。
      // 直後1行固定ではなく、次の数行から既存馬名を探してブロック開始を確定する。
      const name = String(expected.name || "").replace(/[\s・･]/g, "");
      let nameLineOffset = -1;
      for (let k = 1; k <= 12 && i + k < rawLines.length; k += 1) {
        const cand = String(rawLines[i + k] || "").replace(/[\s・･]/g, "");
        if (cand === name || cand.includes(name) || name.includes(cand)) { nameLineOffset = k; break; }
      }
      if (nameLineOffset > 0) starts.push({ i, n, h: expected, nameLineOffset });
    }

    const classifyPositions = (positions, fieldSize = 14) => {
      const first = positions.find((x) => Number.isFinite(x) && x > 0);
      if (!first) return null;
      const pct = first / Math.max(6, fieldSize || 14);
      if (first === 1 || pct <= 0.14) return "逃";
      if (pct <= 0.36) return "先";
      if (pct <= 0.68) return "差";
      return "追";
    };

    starts.forEach((st, idx) => {
      const end = idx + 1 < starts.length ? starts[idx + 1].i : rawLines.length;
      const block = rawLines.slice(st.i + Number(st.nameLineOffset || 1) + 1, end);
      const h = st.h;
      const joined = block.join(" ");

      const explicit = joined.match(/(?:脚質\s*[:：]?\s*)?(逃|先|差|追|自在)\s*(?:中\s*)?(\d+)?\s*週?/) || joined.match(/(?:^|\s)(逃|先|差|追|自在)(?=\s|$)/);
      const explicitStyle = explicit?.[1] || "";
      if (explicit?.[2] && Number.isFinite(Number(explicit[2]))) h.layoffWeeks = Number(explicit[2]);

      const body = joined.match(/(\d{3})kg\s*\(([+\-]?\d+)\)/);
      if (body) h.bodyChange = Number(body[2]) > 0 ? `+${Number(body[2])}` : String(Number(body[2]));
      h.jockeyChange = /(?:^|\s)替[^\s]*|初騎乗/.test(joined);

      const raceStarts = [];
      for (let bi = 0; bi < block.length; bi += 1) {
        const dm = block[bi].match(/^\d{2}\/\d{2}\s+([一-龠ヶァ-ヴー]+)\s+\d{1,2}R$/);
        if (dm) raceStarts.push({ i: bi, track: dm[1] });
      }
      const runs = [];
      raceStarts.slice(0, 5).forEach((rs, ri) => {
        const rend = ri + 1 < raceStarts.length ? raceStarts[ri + 1].i : block.length;
        const seg = block.slice(rs.i, rend);
        const segJoin = seg.join(" ");
        const dm = segJoin.match(surface==='芝'?/芝(\d{3,4})/:/ダ(\d{3,4})/);
        const fs = segJoin.match(/(\d{1,2})頭/);
        let positions = [];
        // 通過順はサイトによって「--」の次行だったり、そのまま1行で並ぶ。
        // 2〜4個の整数（または -）だけで構成される行を候補にし、最後に見つかったものを採用。
        for (let j = 0; j < seg.length; j += 1) {
          const posLine = String(seg[j] || "").replace(/[→＞>・,，]/g, " ").replace(/[()（）]/g, " ").replace(/\s+/g, " ").trim();
          const pm = posLine.match(/^((?:-|\d{1,2})(?:\s+(?:-|\d{1,2})){1,3})$/);
          if (pm) {
            const vals = pm[1].split(/\s+/).map((v) => v === "-" ? NaN : Number(v));
            const finite = vals.filter((v) => Number.isFinite(v));
            if (finite.length >= 2 && finite.every((v) => v >= 1 && v <= 18)) positions = vals;
          }
        }
        if (dm && positions.length) {
          const fieldSize = fs ? Number(fs[1]) : 14;
          runs.push({ track: rs.track, distance: Number(dm[1]), positions, fieldSize, style: classifyPositions(positions, fieldSize) });
        }
      });
      h.recentPositions = runs;

      const votes = { "逃": 0, "先": 0, "差": 0, "追": 0 };
      runs.forEach((r, i) => {
        if (!r.style) return;
        const cond = r.track === track && Number(r.distance) === Number(distance) ? 1.9 : r.track === track ? 1.3 : 1.0;
        const recency = [1.55, 1.35, 1.18, 1.02, 0.90][i] || 0.85;
        votes[r.style] += cond * recency;
      });
      if (explicitStyle && Object.prototype.hasOwnProperty.call(votes, explicitStyle)) votes[explicitStyle] += 2.1;
      const sortedVotes = Object.entries(votes).sort((a,b)=>b[1]-a[1]);
      const totalVote = sortedVotes.reduce((a,[,v])=>a+v,0);
      const top = sortedVotes[0];
      const second = sortedVotes[1];
      let derived = explicitStyle || top?.[0] || "";
      if (top && second && top[1] > 0 && second[1] / top[1] >= 0.80 && [top[0], second[0]].some((x)=>x==="逃"||x==="先") && [top[0], second[0]].some((x)=>x==="差"||x==="追")) derived = "自在";
      if (derived) h.runningStyle = derived;
      h.styleConfidence = totalVote > 0 && top ? Math.round((top[1] / totalVote) * 100) : 0;

      const escapedTrack = String(track).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const recRe = new RegExp(`${escapedTrack}${surface==='芝'?'芝':'ダ'}${Number(distance)}m\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)\\s+(\\d+)`);
      const rec = joined.match(recRe);
      if (rec) h.courseRecord = { win:Number(rec[1]), second:Number(rec[2]), third:Number(rec[3]), other:Number(rec[4]) };
    });

    return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99));
  };

  const parsePaceText = (text, baseList = null) => {
    const raw = String(text || "").replace(/\r/g, "");
    const t = normalizeOcr(raw);
    const m = t.match(/(?:ペース|予測)\s*[:：]?\s*([SMH])/i) || t.match(/\n\s*([SMH])\s*\n/);
    if (m) setPaceType(m[1].toUpperCase());
    const course = t.match(new RegExp(`(${NAR_TRACKS.join("|")})\\s*(\\d{3,4})m?\\s*(?:ダート|ダ)`));
    if (course) { setTrack(course[1]); setDistance(course[2]); setSurface("ダート"); }
    if (!baseList) return null;

    const lines = raw.split("\n").map((x)=>x.replace(/[\t\u3000]+/g," ").replace(/ {2,}/g," ").trim()).filter(Boolean);
    const list = baseList.map((h)=>({...h}));
    const assign = (no, name, value) => {
      const h = list.find((x)=>String(x.umaban)===String(no)) || findHorse(name, list);
      if (!h) return;
      h.paceForecast = String(value);
    };
    for (let i=0;i<lines.length;i++) {
      let m1 = lines[i].match(/^(\d{1,2})\s+([^\s]+)\s+(\d{2}\.\d)$/);
      if (m1) { assign(m1[1],m1[2],m1[3]); continue; }
      if (/^\d{1,2}$/.test(lines[i])) {
        const no=lines[i], name=lines[i+1]||"", val=lines[i+2]||"";
        if (name && /^\d{2}\.\d$/.test(val)) { assign(no,name,val); i+=2; }
      }
    }
    return list;
  };

  const fileToImage = async (file) => {
    const original = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("画像を読み込めませんでした"));
      reader.readAsDataURL(file);
    });
    return await new Promise<HTMLImageElement>((resolve, reject) => {
      const node = new Image();
      node.onload = () => resolve(node);
      node.onerror = () => reject(new Error("画像を開けませんでした"));
      node.src = original;
    });
  };

  const preprocessImage = async (file, mode = "table") => {
    const img = await fileToImage(file);
    const targetWidth = mode === "table" ? 2400 : 2000;
    const scale = Math.max(1, Math.min(3, targetWidth / img.width));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(img.width * scale);
    canvas.height = Math.round(img.height * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("画像処理を開始できませんでした");
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const d = image.data;
    for (let i = 0; i < d.length; i += 4) {
      const gray = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let value;
      if (mode === "table") {
        value = gray < 205 ? Math.max(0, (gray - 115) * 1.85) : 255;
      } else {
        value = gray < 225 ? Math.max(0, (gray - 95) * 1.55) : 255;
      }
      d[i] = d[i + 1] = d[i + 2] = value;
    }
    ctx.putImageData(image, 0, 0);
    return canvas;
  };


  const cropCanvas = (img, x, y, w, h, scale = 2.2) => {
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) throw new Error("画像を切り出せませんでした");
    ctx.imageSmoothingEnabled = true;
    ctx.drawImage(img, x, y, w, h, 0, 0, canvas.width, canvas.height);
    const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (let i = 0; i < data.data.length; i += 4) {
      const r=data.data[i], g=data.data[i+1], b=data.data[i+2];
      const gray = 0.299*r + 0.587*g + 0.114*b;
      const v = gray < 218 ? Math.max(0, (gray - 95) * 1.72) : 255;
      data.data[i]=data.data[i+1]=data.data[i+2]=v;
    }
    ctx.putImageData(data,0,0);
    return canvas;
  };

  const bestHorseName = (text) => {
    const stop = new Set(["出馬表","タイム指数","近走成績","単勝オッズ","人気","騎手","斤量","馬名","全体","スタート","追走","上がり","コメント","厩舎"]);
    const normalized = normalizeOcr(text)
      .replace(/[○◎△▲☆◇□■●]/g, " ")
      .replace(/\d+(?:\.\d+)?/g, " ")
      .replace(/[一-龠]{1,4}(?:師|騎手|調教師)/g, " ");
    const words = normalized.match(/[ァ-ヶー]{4,20}/g) || [];
    const badFragments = ["サンクス", "ソングス", "グツグツ"];
    return words
      .map((x)=>x.replace(/^[ー]+|[ー]+$/g,""))
      .filter((x)=>x.length>=4 && !stop.has(x) && !badFragments.includes(x))
      .sort((a,b)=>b.length-a.length)[0] || "";
  };

  const rowLayout = (type, img) => {
    const h=img.height, w=img.width;
    if (type === "race") return { x:0.01*w, y:0.278*h, width:0.98*w, height:0.708*h };
    if (type === "standard") return { x:0.01*w, y:0.294*h, width:0.98*w, height:0.696*h };
    if (type === "recent") return { x:0.01*w, y:0.294*h, width:0.98*w, height:0.696*h };
    return { x:0, y:0, width:w, height:h };
  };

  const nameColumnLayout = (type, img) => {
    const w=img.width;
    // 対応画面ごとの「馬名列」だけを切り出す。騎手・斤量・コメントは混ぜない。
    if (type === "race") return { x:0.17*w, width:0.48*w };
    if (type === "standard") return { x:0.075*w, width:0.255*w };
    if (type === "recent") return { x:0.09*w, width:0.23*w };
    return { x:0, width:0 };
  };


  const normalizeHorseNameCandidate = (value) => String(value || "")
    .replace(/[\s・･]/g, "")
    .replace(/[○◎△▲☆◇□■●◯]/g, "")
    .replace(/[0-9０-９A-Za-z]/g, "")
    .replace(/^[ー]+|[ー]+$/g, "");

  const isLikelyHorseName = (value) => {
    const name = normalizeHorseNameCandidate(value);
    if (!/^[ァ-ヶー]{4,22}$/.test(name)) return false;
    const stop = ["タイム指数","スタート","オイカケ","追走指数","アガリ指数","近走成績","タンショウオッズ","コメント","データ分析"];
    return !stop.some((word)=>name.includes(word));
  };

  const recognizeNameColumn = async (Tesseract, img, type, progressBase, progressSpan) => {
    const layout = rowLayout(type, img);
    const col = nameColumnLayout(type, img);
    if (!col.width) return {};
    const tableTop = layout.y;
    const tableHeight = layout.height;
    const nameCanvas = cropCanvas(img, col.x, tableTop, col.width, tableHeight, 3.2);
    const variants = [
      { psm:"6", canvas:nameCanvas },
      { psm:"11", canvas:nameCanvas },
    ];
    const votes = {};
    for (let pass=0; pass<variants.length; pass++) {
      const result = await Tesseract.recognize(variants[pass].canvas, "jpn", {
        tessedit_pageseg_mode: variants[pass].psm,
        preserve_interword_spaces:"1",
        logger:(m)=>{ if(m.status==="recognizing text") setScanProgress(Math.round(progressBase + (pass+(m.progress||0))/variants.length*progressSpan)); }
      });
      const words = result?.data?.words || [];
      words.forEach((word)=>{
        const candidate = normalizeHorseNameCandidate(word.text);
        if (!isLikelyHorseName(candidate)) return;
        const cy = ((word.bbox?.y0 || 0) + (word.bbox?.y1 || 0)) / 2;
        const originalY = cy / 3.2;
        const row = Math.max(1, Math.min(18, Math.floor(originalY / (tableHeight / 11)) + 1));
        const conf = Number(word.confidence || word.conf || 0);
        votes[row] ||= [];
        votes[row].push({ candidate, conf });
      });
      // Tesseract may merge words into lines. Keep one katakana block per OCR line as a fallback.
      const lines = normalizeOcr(result?.data?.text || "").split("\n").map(x=>x.trim()).filter(Boolean);
      lines.forEach((line, index)=>{
        const candidates = (line.match(/[ァ-ヶー]{4,22}/g) || []).map(normalizeHorseNameCandidate).filter(isLikelyHorseName);
        if (!candidates.length) return;
        const row = Math.max(1, Math.min(11, index + 1));
        votes[row] ||= [];
        candidates.forEach(candidate=>votes[row].push({candidate, conf:35}));
      });
    }
    const resultMap = {};
    Object.entries(votes).forEach(([row, rawItems])=>{
      const items = rawItems as Array<{candidate:string; conf:number}>;
      const grouped: Record<string, number> = {};
      items.forEach(({candidate,conf})=>{ grouped[candidate]=(grouped[candidate]||0)+Math.max(1,conf); });
      const selected = Object.entries(grouped).sort((a,b)=>b[1]-a[1] || b[0].length-a[0].length)[0]?.[0];
      if (selected) resultMap[row]=selected;
    });
    return resultMap;
  };

  const recognizeHorseRows = async (Tesseract, file, type, baseList, progressBase, progressSpan) => {
    const img = await fileToImage(file);
    const layout = rowLayout(type, img);
    const nameLayout = nameColumnLayout(type, img);
    const list = baseList.length ? baseList.map((h)=>({...h})) : Array.from({length:11},(_,i)=>({...emptyHorse(),umaban:String(i+1)}));
    const rows = 11;
    // Recognize the complete name column first. This preserves vertical position and avoids
    // mixing jockey names or stable comments into the horse-name field.
    const columnNames = type === "race"
      ? await recognizeNameColumn(Tesseract, img, type, progressBase, progressSpan * 0.28)
      : {};
    Object.entries(columnNames).forEach(([row,name])=>{
      const horse = list.find((x)=>String(x.umaban)===String(row));
      if (horse && isLikelyHorseName(name)) horse.name = name;
    });
    const rowH = layout.height / rows;
    for (let i=0;i<rows;i++) {
      setScanLog(`${SCAN_TYPES.find((x)=>x[0]===type)?.[1] || type}：${i+1}番を解析中…`);
      const pad = rowH * 0.06;
      const rowY = layout.y + i*rowH + pad;
      const rowCanvas = cropCanvas(img, layout.x, rowY, layout.width, rowH-pad*2, 2.25);
      const rowResult = await Tesseract.recognize(rowCanvas, "jpn+eng", {
        tessedit_pageseg_mode: "7",
        preserve_interword_spaces: "1",
        logger:(m)=>{ if(m.status==="recognizing text") setScanProgress(Math.round(progressBase + ((i+(m.progress||0)*0.65)/rows)*progressSpan)); }
      });
      const raw = normalizeOcr(rowResult?.data?.text || "").replace(/\n+/g," ").trim();
      let h = list.find((x)=>String(x.umaban)===String(i+1));
      if (!h) { h={...emptyHorse(),umaban:String(i+1)}; list.push(h); }

      // 馬名は専用の狭い列だけを別OCR。既に出馬表で確定済みなら指数画像では上書きしない。
      if (!h.name && nameLayout.width > 0) {
        const nameCanvas = cropCanvas(img, nameLayout.x, rowY, nameLayout.width, rowH-pad*2, 3.0);
        const attempts = [];
        for (const psm of ["7","13"]) {
          const nameResult = await Tesseract.recognize(nameCanvas, "jpn", {
            tessedit_pageseg_mode: psm,
            preserve_interword_spaces: "1",
            logger:(m)=>{ if(m.status==="recognizing text") setScanProgress(Math.round(progressBase + ((i+0.65+(m.progress||0)*0.35)/rows)*progressSpan)); }
          });
          const candidate = bestHorseName(nameResult?.data?.text || "");
          if (isLikelyHorseName(candidate)) attempts.push(candidate);
        }
        const candidate = attempts.sort((a,b)=>b.length-a.length)[0] || "";
        if (candidate) h.name=candidate;
      }

      if (type === "race") {
        const sex=raw.match(/(牡|牝|セ)\s*(\d{1,2})/); if(sex) h.sex=`${sex[1]}${sex[2]}`;
        const oddsPop=raw.match(/(\d{1,3}(?:\.\d)?)\s*(?:倍)?\s*(\d{1,2})\s*人気/);
        if(oddsPop){h.odds=oddsPop[1];h.ninki=oddsPop[2];}
        const weightMatches=[...(raw.matchAll(/(?:^|\s)([45]\d(?:\.\d)?)(?=\s|$)/g))];
        if(weightMatches.length) h.weight=weightMatches[weightMatches.length-1][1];
        const jockey=raw.match(/([一-龠]{2,5}|[ァ-ヶー]{2,8})\s*(?:△|▲|☆|◇)?\s*[45]\d(?:\.\d)?/);
        if(jockey && jockey[1]!==h.name && !/^(牡|牝|人気|馬名)$/.test(jockey[1])) h.jockey=jockey[1];
      } else if (type === "standard") {
        const vals=(raw.match(/(?<![\d.])-?\d{1,3}(?:\.\d)?\*?/g)||[]).map(v=>v.replace("*","")).filter(v=>Number(v)>=20&&Number(v)<=140);
        if(vals.length>=4){h.best=vals[0];h.start=vals[1];h.oikake=vals[2];h.agari=vals[3];}
        if(vals.length>=5) h.avg5=vals[4];
        if(vals.length>=6) h.dist=vals[5];
        if(vals.length>=7) h.course=vals[6];
      } else if (type === "recent") {
        const vals=(raw.match(/(?<![\d.])-?\d{1,3}(?:\.\d)?\*?/g)||[]).map(v=>v.replace("*","")).filter(v=>Number(v)>=20&&Number(v)<=140);
        if(vals.length) h.avg5=vals[0];
        if(vals.length>=4){h.r3=vals[vals.length-3];h.r2=vals[vals.length-2];h.r1=vals[vals.length-1];}
      }
    }
    return list.sort((a,b)=>Number(a.umaban)-Number(b.umaban));
  };

  const assignCommentsByKnownNames = (text, baseList) => {
    const normalized = normalizeOcr(text);
    const list = baseList.map((h)=>({...h}));
    const found = list
      .filter((h)=>h.name && h.name.length>=4)
      .map((h)=>({ h, pos: normalized.indexOf(h.name) }))
      .filter((x)=>x.pos>=0)
      .sort((a,b)=>a.pos-b.pos);
    found.forEach((item, idx)=>{
      const end = idx+1<found.length ? found[idx+1].pos : normalized.length;
      let block = normalized.slice(item.pos + item.h.name.length, end)
        .replace(/^\s*[【\[].*?[】\]]\s*/, "")
        .replace(/^\s*(?:○|◎|△|▲|☆|◇)+\s*/, "")
        .trim();
      if (block.length > 240) block = block.slice(0,240);
      if (block.length>=6) {
        item.h.comment=block;
        
      }
    });
    return list;
  };

  const combineOcrTexts = (a, b) => {
    const lines = [...normalizeOcr(a).split("\n"), ...normalizeOcr(b).split("\n")]
      .map((x) => x.trim()).filter(Boolean);
    const seen = new Set();
    return lines.filter((line) => {
      const key = line.replace(/\s/g, "");
      if (key.length < 2 || seen.has(key)) return false;
      seen.add(key); return true;
    }).join("\n");
  };

  const recognizeLocal = async (Tesseract, file, index, total, label) => {
    const tableCanvas = await preprocessImage(file, "table");
    const sparseCanvas = await preprocessImage(file, "text");
    const run = async (image, psm, offset, span) => {
      const result = await Tesseract.recognize(image, "jpn+eng", {
        tessedit_pageseg_mode: String(psm),
        preserve_interword_spaces: "1",
        logger: (m) => {
          if (m.status === "recognizing text") {
            const local = offset + (m.progress || 0) * span;
            setScanProgress(Math.round(((index + local) / total) * 100));
          }
        }
      });
      return result?.data?.text || "";
    };
    setScanLog(`${label}を表モードで解析中…`);
    const first = await run(tableCanvas, 6, 0, 0.56);
    setScanLog(`${label}を文字検出モードで再確認中…`);
    const second = await run(sparseCanvas, 11, 0.56, 0.44);
    return combineOcrTexts(first, second);
  };

  const extractHorseCandidates = (text) => {
    const stop = new Set(["出馬表","タイム指数","近走成績","馬名","騎手","人気","単勝オッズ","全体","スタート","追走","上がり","前走","性齢","斤量"]);
    const candidates = [];
    normalizeOcr(text).split("\n").forEach((line) => {
      const pieces = line.match(/[ァ-ヶー一-龠A-Za-z]{3,18}/g) || [];
      pieces.forEach((word) => {
        const clean = word.replace(/[年月日時芝牝牡人気良稍重不調]/g, "");
        if (clean.length >= 3 && !stop.has(word) && !stop.has(clean)) candidates.push(word);
      });
    });
    return [...new Set(candidates)];
  };

  const enrichRaceFromLooseText = (text, baseList) => {
    let list = parseRaceText(text, baseList);
    const lines = normalizeOcr(text).split("\n").map((x)=>x.trim()).filter(Boolean);
    const names = extractHorseCandidates(text);
    // 馬番を伴わない認識でも、オッズ・人気の並びから行を復元する。
    const oddsRows = [];
    lines.forEach((line) => {
      const m = line.match(/(?:^|\s)(\d{1,2})\s+([^\d]{2,24}?)\s+(\d{1,3}(?:\.\d)?)\s+(\d{1,2})\s*人気/);
      if (m) oddsRows.push({ umaban:m[1], name:m[2].trim(), odds:m[3], ninki:m[4] });
    });
    oddsRows.forEach((r) => {
      let h = list.find((x)=>String(x.umaban)===r.umaban) || findHorse(r.name,list);
      if (!h) { h={...emptyHorse(),...r}; list.push(h); }
      Object.assign(h,r);
    });
    if (list.length < 2 && names.length) {
      const likely = names.filter((n)=>/^[ァ-ヶーA-Za-z]{4,18}$/.test(n)).slice(0,18);
      likely.forEach((name, i)=>{
        if (!findHorse(name,list)) list.push({...emptyHorse(),umaban:String(i+1),name});
      });
    }
    return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99));
  };

  const analyzeWithLocalOcr = async (entries) => {
    const Tesseract = await loadTesseract();
    const texts = { ...scanText };
    for (let i = 0; i < entries.length; i++) {
      const [type, file] = entries[i];
      const label = SCAN_TYPES.find((x)=>x[0]===type)?.[1] || type;
      texts[type] = await recognizeLocal(Tesseract, file, i, entries.length, label);
    }
    setScanText(texts);
    let next = horses.map((h)=>({ ...h }));
    // 対応サイトの表は11行に分割し、馬番を1〜11で固定して読む。
    // 全画面OCRのゴミ文字を馬名として採用しない。
    const selected = Object.fromEntries(entries);
    if (selected.race) { setActiveSavedRaceId(null); setResultEntryMode(false); setResultOrderInput(''); }
    let rowStep = 0;
    const rowTypes = ["race","standard","recent"].filter((t)=>selected[t]);
    const span = rowTypes.length ? 72 / rowTypes.length : 0;
    for (const t of rowTypes) {
      next = await recognizeHorseRows(Tesseract, selected[t], t, next, 24 + rowStep*span, span);
      rowStep++;
    }
    if (texts.pace) parsePaceText(texts.pace);
    if (texts.comment) next = assignCommentsByKnownNames(texts.comment, next);
    // 行解析で空欄の項目だけ、全画面OCR結果から補う。
    if (texts.race) {
      const loose = parseRaceText(texts.race, next);
      next = next.map((h)=>{
        const x=loose.find((v)=>String(v.umaban)===String(h.umaban));
        return x ? {...x,...Object.fromEntries(Object.entries(h).filter(([,v])=>v!==""))} : h;
      });
    }
    next = next.filter((h)=>h.name || h.best || h.start || h.oikake || h.agari || h.comment || h.odds || h.jockey)
      .sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99));
    setHorses(next);
    return next.filter((h)=>h.name && h.name !== "馬名").length;
  };

  const fileToCompressedDataUrl = async (file) => {
    const img = await fileToImage(file);
    const maxSide = 2200;
    const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.width * scale));
    canvas.height = Math.max(1, Math.round(img.height * scale));
    const ctx = canvas.getContext("2d");
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL("image/jpeg", 0.9);
  };


  const azureCell = (value) => String(value || "")
    .replace(/\s+/g, " ")
    .replace(/[｜|]/g, " ")
    .trim();

  const azureNumber = (value, min = -Infinity, max = Infinity) => {
    const m = azureCell(value).replace(/,/g, "").match(/-?\d+(?:\.\d+)?/);
    if (!m) return "";
    const n = Number(m[0]);
    return Number.isFinite(n) && n >= min && n <= max ? String(n) : "";
  };

  const azureInteger = (value, min = -Infinity, max = Infinity) => {
    const text = azureCell(value).replace(/,/g, "");
    const m = text.match(/(?:^|\D)(-?\d{1,3})(?:\D|$)/);
    if (!m) return "";
    const n = Number(m[1]);
    return Number.isInteger(n) && n >= min && n <= max ? String(n) : "";
  };

  const INVALID_HORSE_NAMES = new Set([
    "selected", "select", "option", "undefined", "null", "馬名", "騎手", "斤量",
    "人気", "オッズ", "出馬表", "タイム指数", "スタート", "追走", "上がり",
  ]);

  const cleanHorseName = (value) => {
    const raw = String(value || "").replace(/[\s・･]/g, "").trim();
    if (!raw || INVALID_HORSE_NAMES.has(raw.toLowerCase())) return "";
    if (!/^[ァ-ヶーA-Za-z]{3,24}$/.test(raw)) return "";
    return raw;
  };

  const cleanJockeyName = (value, horseName = "") => {
    const raw = azureCell(value).replace(/[△▲☆◇◎○]/g, "").replace(/\s+/g, "").trim();
    if (!raw || /^(馬名|騎手|斤量|人気|オッズ|牡|牝|セ)$/.test(raw)) return "";
    // 馬名の先頭数文字を騎手欄として誤認したケースを除外
    if (horseName && (horseName.startsWith(raw) || raw.startsWith(horseName))) return "";
    // 国内騎手名は通常、漢字を含む。純カタカナは馬名断片の可能性が高いので除外
    if (!/[一-龠々]/.test(raw)) return "";
    const m = raw.match(/[一-龠々]{1,5}(?:[ぁ-ん]{0,3}|[一-龠々]{0,4})/);
    return m?.[0] || "";
  };

  const nameFromComment = (comment) => {
    const text = String(comment || "").replace(/[\s・･]/g, "");
    const beforeStable = text.split(/[【\[]/)[0] || "";
    const candidates = beforeStable.match(/[ァ-ヶー]{3,24}/g) || [];
    return candidates
      .map(cleanHorseName)
      .filter(Boolean)
      .sort((a, b) => b.length - a.length)[0] || "";
  };

  const sanitizeHorseRecord = (horse) => {
    const h = autoCompleteHorseFactors({ ...horse }, { track, surface, distance, raceClass });
    const cleaned = cleanHorseName(h.name);
    h.name = cleaned || nameFromComment(h.comment);
    const pop = Number(String(h.ninki ?? "").trim());
    h.ninki = Number.isInteger(pop) && pop >= 1 && pop <= 20 ? String(pop) : "";
    const odds = Number(String(h.odds ?? "").trim());
    h.odds = Number.isFinite(odds) && odds > 0 && odds < 10000 ? String(odds) : "";
    h.jockey = cleanJockeyName(h.jockey, h.name) || "";
    // 距離・コース指数は専用列から確実に取れた値だけ残す。主要指数の複製は除外。
    for (const key of ["dist", "course"]) {
      const v = String(h[key] ?? "").trim();
      if (!/^\d{1,3}$/.test(v) || [h.best, h.start, h.oikake, h.agari, h.avg5].includes(v)) h[key] = "";
    }
    return h;
  };

  const azureHorseName = (value) => {
    const text = azureCell(value)
      .replace(/[◎○▲△☆◇●◉◯]/g, " ")
      .replace(/(?:牡|牝|セ)\s*\d{1,2}.*/, "")
      .replace(/\d+(?:\.\d+)?.*/, "")
      .trim();
    const candidates = text.match(/[ァ-ヶーA-Za-z]{3,22}/g) || [];
    return candidates
      .map(cleanHorseName)
      .filter(Boolean)
      .filter((x) => !/^(タイム指数|スタート|追走|上がり|オッズ|チェック|切替|人気|出馬表)$/.test(x))
      .sort((a, b) => b.length - a.length)[0] || "";
  };

  const azureHeaderIndex = (rows, aliases, maxHeaderRows = 6) => {
    const limit = Math.min(maxHeaderRows, rows.length);
    let best = -1;
    for (let c = 0; c < Math.max(0, ...rows.slice(0, limit).map((r) => r.length)); c++) {
      const combined = rows.slice(0, limit).map((r) => azureCell(r[c])).join(" ");
      if (aliases.some((a) => combined.includes(a))) { best = c; break; }
    }
    return best;
  };

  const azureLeadingHorseNumber = (value) => {
    const text = azureCell(value)
      .replace(/[①②③④⑤⑥⑦⑧⑨⑩]/g, (ch) => String("①②③④⑤⑥⑦⑧⑨⑩".indexOf(ch) + 1))
      .replace(/^[枠馬番\s:：-]+/, "")
      .trim();
    const exact = text.match(/^(?:0?)([1-9]|1\d|20)$/);
    if (exact) return exact[1];
    // 「1 1 セイリュウ」「10 エストレアボニータ」のような結合セルにも対応
    const lead = text.match(/^([1-9]|1\d|20)(?:\s+([1-9]|1\d|20))?(?=\s|[ァ-ヶーA-Za-z])/);
    if (lead) return lead[2] || lead[1];
    return "";
  };

  const azureRowHorseNumber = (row) => {
    for (let c = 0; c < Math.min(6, row.length); c++) {
      const n = azureLeadingHorseNumber(row[c]);
      if (n) return n;
    }
    const joined = row.slice(0, 6).map(azureCell).join(" ");
    return azureLeadingHorseNumber(joined);
  };


  const azureSpatialLines = (payload) => (payload?.pages || [])
    .flatMap((page) => page?.lines || [])
    .filter((line) => line && line.content)
    .map((line) => ({ ...line, content: azureCell(line.content) }));

  const azureMedian = (values) => {
    const sorted = values.filter((v) => Number.isFinite(v) && v > 0).sort((a, b) => a - b);
    if (!sorted.length) return 0.018;
    return sorted[Math.floor(sorted.length / 2)];
  };

  const azureRowBands = (payload) => {
    const lines = azureSpatialLines(payload);
    const medianHeight = azureMedian(lines.map((line) => Number(line.height || 0)));
    const anchors = lines
      .map((line) => ({ line, n: azureLeadingHorseNumber(line.content) }))
      .filter((item) => item.n && Number(item.line.centerX) < 0.34 && Number(item.line.centerY) > 0.14)
      .map((item) => ({ n: Number(item.n), y: Number(item.line.centerY), x: Number(item.line.centerX) }))
      .sort((a, b) => a.y - b.y);
    const unique = [];
    for (const anchor of anchors) {
      if (!unique.some((item) => item.n === anchor.n || Math.abs(item.y - anchor.y) < medianHeight * 0.75)) unique.push(anchor);
    }
    return unique.map((anchor, index) => {
      const prevY = index ? unique[index - 1].y : anchor.y - medianHeight * 2.5;
      const nextY = index + 1 < unique.length ? unique[index + 1].y : anchor.y + medianHeight * 2.5;
      const top = (prevY + anchor.y) / 2;
      const bottom = (anchor.y + nextY) / 2;
      const rowLines = lines.filter((line) => Number(line.centerY) >= top && Number(line.centerY) < bottom).sort((a, b) => Number(a.x) - Number(b.x));
      return { umaban: String(anchor.n), y: anchor.y, top, bottom, lines: rowLines, text: rowLines.map((line) => line.content).join(" ") };
    });
  };

  const azureHeaderCenters = (payload, aliases) => {
    const lines = azureSpatialLines(payload);
    const result: any = {};
    Object.entries(aliases as Record<string, string[]>).forEach(([key, words]) => {
      const hit = lines
        .filter((line) => Number(line.centerY) < 0.55 && words.some((word) => line.content.includes(word)))
        .sort((a, b) => Number(b.width || 0) - Number(a.width || 0))[0];
      if (hit) result[key] = Number(hit.centerX);
    });
    return result;
  };

  const nearestSpatialValue = (row, centerX, parser, maxDistance = 0.11) => {
    if (!Number.isFinite(centerX)) return "";
    const candidates = row.lines
      .map((line) => ({ line, distance: Math.abs(Number(line.centerX) - centerX), value: parser(line.content) }))
      .filter((item) => item.value !== "" && item.distance <= maxDistance)
      .sort((a, b) => a.distance - b.distance);
    return candidates[0]?.value || "";
  };

  const mergeAzureRaceSpatial = (payload, baseList) => {
    const rows = azureRowBands(payload);
    const list = baseList.map((h) => ({ ...h }));
    const headers: any = azureHeaderCenters(payload, { name: ["馬名"], jockey: ["騎手"], weight: ["斤量"], odds: ["オッズ", "単勝"], pop: ["人気"] });
    for (const row of rows) {
      let h = list.find((x) => String(x.umaban) === row.umaban);
      if (!h) { h = { ...emptyHorse(), umaban: row.umaban }; list.push(h); }
      const nameCandidates = row.lines
        .filter((line) => Number(line.centerX) > 0.10 && Number(line.centerX) < 0.62)
        .map((line) => azureHorseName(line.content))
        .filter((name) => name && name.length >= 3)
        .sort((a, b) => b.length - a.length);
      const nearestName = nearestSpatialValue(row, headers.name, azureHorseName, 0.22);
      const name = nearestName || nameCandidates[0] || "";
      if (!h.name && name && !/^(馬名|厩舎コメント)$/.test(name)) h.name = name;
      const sex = row.text.match(/(牡|牝|セ)\s*(\d{1,2})/);
      if (sex) h.sex = `${sex[1]}${sex[2]}`;
      const weight = nearestSpatialValue(row, headers.weight, (v) => azureNumber(v, 45, 65), 0.12) || (row.text.match(/(?:牡|牝|セ)\s*\d{1,2}.*?([45]\d(?:\.\d)?)/)?.[1] || "");
      if (!h.weight && weight) h.weight = weight;
      const jockey = nearestSpatialValue(row, headers.jockey, (v) => cleanJockeyName(v, h.name), 0.17);
      if (!h.jockey && jockey) h.jockey = jockey;
      const odds = nearestSpatialValue(row, headers.odds, (v) => azureNumber(v, 1, 9999), 0.12);
      if (!h.odds && odds) h.odds = odds;
      const pop = nearestSpatialValue(row, headers.pop, (v) => azureInteger(v, 1, 20), 0.10) || row.text.match(/(\d{1,2})\s*人気/)?.[1] || "";
      if (!h.ninki && pop) h.ninki = pop;
    }
    return list.sort((a, b) => Number(a.umaban || 99) - Number(b.umaban || 99));
  };

  const mergeAzureIndexSpatial = (payload, baseList, recentMode) => {
    const rows = azureRowBands(payload);
    const list = baseList.map((h) => ({ ...h }));
    const headers: any = azureHeaderCenters(payload, {
      name: ["馬名"], overall: recentMode ? ["総合", "過去1年最高"] : ["全体", "最高"], start: ["スタート"], chase: ["追走"], finish: ["上がり"],
      avg5: ["5走平均"], dist: ["距離"], course: ["コース"], r3: ["3走前", "3走"], r2: ["2走前", "2走"], r1: ["前走"],
    });
    for (const row of rows) {
      let h = list.find((x) => String(x.umaban) === row.umaban);
      if (!h) { h = { ...emptyHorse(), umaban: row.umaban }; list.push(h); }
      if (!h.name) {
        const name = nearestSpatialValue(row, headers.name, azureHorseName, 0.20) || row.lines.map((line) => azureHorseName(line.content)).filter(Boolean).sort((a,b)=>b.length-a.length)[0] || "";
        if (name) h.name = name;
      }
      const assign = (key, center) => {
        if (h[key] !== "" && h[key] !== null && h[key] !== undefined) return;
        const value = nearestSpatialValue(row, center, (v) => azureInteger(v.replace(/\*/g, ""), 20, 120), 0.075);
        if (value) h[key] = value;
      };
      assign("best", headers.overall); assign("start", headers.start); assign("oikake", headers.chase); assign("agari", headers.finish);
      assign("avg5", headers.avg5);
      if (recentMode) {
        assign("r3", headers.r3); assign("r2", headers.r2); assign("r1", headers.r1);
      }
      // 「距離&コース」の結合見出しは同じ数値を複数列へ誤配置しやすいので自動投入しない。

      if (!h.best || !h.start || !h.oikake || !h.agari) {
        const numeric = row.lines
          .filter((line) => Number(line.centerX) > 0.24)
          .map((line) => azureInteger(line.content.replace(/\*/g, ""), 20, 120))
          .filter(Boolean);
        if (!recentMode && numeric.length >= 4) {
          if (!h.best) h.best = numeric[0]; if (!h.start) h.start = numeric[1]; if (!h.oikake) h.oikake = numeric[2]; if (!h.agari) h.agari = numeric[3];
          if (!h.avg5 && numeric[4]) h.avg5 = numeric[4];
        }
      }
    }
    return list.sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99));
  };

  const mergeAzureCommentSpatial = (payload, baseList) => {
    const rows = azureRowBands(payload);
    const list = baseList.map((h) => ({ ...h }));
    for (const row of rows) {
      const h = list.find((x) => String(x.umaban) === row.umaban);
      if (!h) continue;
      const comment = row.lines
        .filter((line) => Number(line.centerX) > 0.08)
        .map((line) => line.content)
        .filter((text) => text !== h.name && !/^(?:[1-9]|1\d|20)$/.test(text))
        .join(" ")
        .replace(new RegExp(`^[○◎△▲]?${h.name ? h.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") : ""}\\s*`), "")
        .trim();
      if (comment.length >= 6) { h.comment = comment.slice(0, 500);  }
    }
    return list;
  };

  const azureNameCandidates = (value) => {
    const text = azureCell(value)
      .replace(/[◎○▲△☆◇●◉◯]/g, " ")
      .replace(/(?:牡|牝|セ)\s*\d{1,2}/g, " ")
      .replace(/\d+(?:\.\d+)?/g, " ");
    return (text.match(/[ァ-ヶー]{3,24}/g) || [])
      .filter((name) => !/^(タイム指数|スタート指数|追走指数|上がり指数|タイム予測|ポジション|コメント|オッズ|データ分析|レース結果|出馬表|馬名|騎手|斤量|人気)$/.test(name));
  };

  const mergeAzureGenericTextRows = (payload, baseList) => {
    const list = baseList.map((h) => ({ ...h }));
    const lines = azureSpatialLines(payload);
    for (const line of lines) {
      const umaban = azureLeadingHorseNumber(line.content);
      if (!umaban) continue;
      const names = azureNameCandidates(line.content).sort((a, b) => b.length - a.length);
      if (!names.length) continue;
      let h = list.find((x) => String(x.umaban) === String(umaban));
      if (!h) { h = { ...emptyHorse(), umaban: String(umaban) }; list.push(h); }
      if (!h.name || h.name === "馬名") h.name = names[0];
    }
    // Azureが行を分割した場合は、馬番アンカーの直後にある馬名候補を縦位置で割り当てる
    const bands = azureRowBands(payload);
    for (const row of bands) {
      let h = list.find((x) => String(x.umaban) === row.umaban);
      if (!h) { h = { ...emptyHorse(), umaban: row.umaban }; list.push(h); }
      if (h.name && h.name !== "馬名") continue;
      const candidates = row.lines
        .filter((line) => Number(line.centerX) > 0.10 && Number(line.centerX) < 0.70)
        .flatMap((line) => azureNameCandidates(line.content))
        .sort((a, b) => b.length - a.length);
      if (candidates[0]) h.name = candidates[0];
    }
    return list;
  };

  const pickAzureTable = (tables, type) => {
    const scored = (tables || []).map((table) => {
      const rows = table?.rows || [];
      const text = rows.flat().join(" ");
      const horseRows = rows.filter((r) => azureRowHorseNumber(r)).length;
      let score = horseRows * 5 + Math.min(rows.length, 20);
      if (type === "race" && /馬名|オッズ|人気|騎手/.test(text)) score += 35;
      if (type === "standard" && /スタート|追走|上がり|5走平均/.test(text)) score += 40;
      if (type === "recent" && /過去1年|前走|3走前|2走前|5走平均/.test(text)) score += 40;
      if (type === "pace" && /前半3F|後半3F|予測タイム|ペース/.test(text)) score += 35;
      if (type === "comment" && /厩舎|コメント|厩舎の話/.test(text)) score += 25;
      return { table, score };
    }).sort((a, b) => b.score - a.score);
    return scored[0]?.table || null;
  };

  const mergeAzureRaceTable = (payload, baseList) => {
    const table = pickAzureTable(payload.tables, "race");
    if (!table) return mergeAzureGenericTextRows(payload, mergeAzureRaceSpatial(payload, baseList));
    const rows = table.rows || [];
    const nameCol = azureHeaderIndex(rows, ["馬名"]);
    const jockeyCol = azureHeaderIndex(rows, ["騎手"]);
    const weightCol = azureHeaderIndex(rows, ["斤量"]);
    const oddsCol = azureHeaderIndex(rows, ["単勝オッズ", "オッズ"]);
    const popCol = azureHeaderIndex(rows, ["人気"]);
    const sexCol = azureHeaderIndex(rows, ["性齢", "年齢"]);
    const list = baseList.map((h) => ({ ...h }));

    rows.forEach((row) => {
      const umaban = azureRowHorseNumber(row);
      if (!umaban) return;
      let name = nameCol >= 0 ? azureHorseName(row[nameCol]) : "";
      if (!name) {
        const all = row.map(azureHorseName).filter(Boolean);
        name = all.sort((a, b) => b.length - a.length)[0] || "";
      }
      let h = list.find((x) => String(x.umaban) === umaban);
      if (!h) { h = { ...emptyHorse(), umaban }; list.push(h); }
      if (name) h.name = name;
      const rowText = row.map(azureCell).join(" ");
      const sex = sexCol >= 0 ? azureCell(row[sexCol]).match(/(牡|牝|セ)\s*(\d{1,2})/) : rowText.match(/(牡|牝|セ)\s*(\d{1,2})/);
      if (sex) h.sex = `${sex[1]}${sex[2]}`;
      const weight = weightCol >= 0 ? azureNumber(row[weightCol], 45, 65) : "";
      if (weight) h.weight = weight;
      if (jockeyCol >= 0) {
        const jockey = cleanJockeyName(row[jockeyCol], h.name);
        if (jockey) h.jockey = jockey;
      }
      // 「6.5 4人気」のような明示表記を最優先し、オッズと人気の列ずれを防ぐ
      const op = rowText.match(/(\d{1,3}(?:\.\d+)?)\s*(\d{1,2})\s*人気/);
      if (op) {
        h.odds = op[1];
        h.ninki = op[2];
      } else {
        const odds = oddsCol >= 0 ? azureNumber(row[oddsCol], 1, 9999) : "";
        if (odds) h.odds = odds;
        const pop = popCol >= 0 ? azureInteger(row[popCol], 1, 20) : "";
        if (pop) h.ninki = pop;
      }
    });
    const spatial = mergeAzureRaceSpatial(payload, list);
    const generic = mergeAzureGenericTextRows(payload, spatial);
    return generic.sort((a, b) => Number(a.umaban || 99) - Number(b.umaban || 99));
  };

  const mergeAzureIndexTable = (payload, baseList, recentMode) => {
    const table = pickAzureTable(payload.tables, recentMode ? "recent" : "standard");
    if (!table) return mergeAzureIndexSpatial(payload, baseList, recentMode);
    const rows = table.rows || [];
    const list = baseList.map((h) => ({ ...h }));
    const cols = {
      name: azureHeaderIndex(rows, ["馬名"]),
      overall: azureHeaderIndex(rows, recentMode ? ["総合", "過去1年最高"] : ["全体", "最高"]),
      start: azureHeaderIndex(rows, ["スタート"]),
      chase: azureHeaderIndex(rows, ["追走"]),
      finish: azureHeaderIndex(rows, ["上がり"]),
      avg5: azureHeaderIndex(rows, ["5走平均"]),
      dist: azureHeaderIndex(rows, ["距離"]),
      course: azureHeaderIndex(rows, ["コース"]),
      r3: azureHeaderIndex(rows, ["3走前", "3走"]),
      r2: azureHeaderIndex(rows, ["2走前", "2走"]),
      r1: azureHeaderIndex(rows, ["前走"]),
    };
    rows.forEach((row) => {
      const umaban = azureRowHorseNumber(row);
      if (!umaban) return;
      let h = list.find((x) => String(x.umaban) === umaban);
      if (!h) { h = { ...emptyHorse(), umaban }; list.push(h); }
      if (!h.name && cols.name >= 0) {
        const nm = azureHorseName(row[cols.name]);
        if (nm) h.name = nm;
      }
      const setVal = (key, col, min = 0, max = 140) => {
        if (col >= 0) { const v = azureNumber(row[col], min, max); if (v) h[key] = v; }
      };
      setVal("best", cols.overall, 0, 140);
      setVal("start", cols.start, 0, 140);
      setVal("oikake", cols.chase, 0, 140);
      setVal("agari", cols.finish, 0, 140);
      setVal("avg5", cols.avg5, 0, 140);
      if (recentMode) {
        setVal("r3", cols.r3, 0, 140);
        setVal("r2", cols.r2, 0, 140);
        setVal("r1", cols.r1, 0, 140);
      }
      // 距離・コース指数は結合セル誤認識が多いため、確実な専用入力がある時だけ手動補完する。
    });
    // 表認識で一部の馬だけ空欄になった場合は、座標OCRの同じ馬番から「空欄だけ」を補完する。
    // 既に表から取れた値は上書きしないため、オッズ・斤量などの誤配置リスクを抑える。
    const spatial = mergeAzureIndexSpatial(payload, list, recentMode);
    const spatialByNo = new Map(spatial.map((x:any) => [String(x.umaban), x]));
    const fillKeys = recentMode ? ["best","start","oikake","agari","avg5","r3","r2","r1"] : ["best","start","oikake","agari","avg5"];
    list.forEach((h:any) => {
      const src:any = spatialByNo.get(String(h.umaban));
      if (!src) return;
      fillKeys.forEach((key) => {
        if ((h[key] === "" || h[key] === null || h[key] === undefined) && src[key] !== "" && src[key] !== null && src[key] !== undefined) h[key] = src[key];
      });
    });
    return list.sort((a, b) => Number(a.umaban || 99) - Number(b.umaban || 99));
  };

  const mergeAzureComments = (payload, baseList) => {
    const table = pickAzureTable(payload.tables, "comment");
    if (!table) return mergeAzureCommentSpatial(payload, baseList);
    const list = baseList.map((h) => ({ ...h }));
    (table.rows || []).forEach((row) => {
      const umaban = azureRowHorseNumber(row);
      if (!umaban) return;
      const h = list.find((x) => String(x.umaban) === umaban);
      if (!h) return;
      const cells = row.map(azureCell).filter(Boolean);
      const comment = cells
        .filter((x) => x !== umaban && x !== h.name && !/^枠?\d+$/.test(x))
        .sort((a, b) => b.length - a.length)[0] || "";
      if (comment.length >= 6) {
        h.comment = comment.slice(0, 400);
        
      }
    });
    return mergeAzureCommentSpatial(payload, list);
  };

  const analyzeWithAzure = async (entries) => {
    const texts = { ...scanText };
    const payloads: any = {};
    for (let i = 0; i < entries.length; i++) {
      const [type, file] = entries[i];
      const label = SCAN_TYPES.find((x)=>x[0]===type)?.[1] || type;
      setScanLog(`${label}をAzure Document Intelligenceで解析中…`);
      setScanProgress(Math.round((i / entries.length) * 90) + 2);
      const image = await fileToCompressedDataUrl(file);
      const response = await fetch("/api/analyze", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // サーバー側に ANALYZE_TOKEN を設定した場合のみ必要。端末のlocalStorageに 'nar-analyze-token' を保存しておく。
          ...(() => { try { const t = localStorage.getItem("nar-analyze-token"); return t ? { "x-analyze-token": t } : {}; } catch { return {}; } })(),
        },
        body: JSON.stringify({ image, type }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        setAzureDebug((prev)=>({ ...prev, [type]: { httpStatus: response.status, ...payload } }));
        throw new Error(payload?.error || `${label}の解析に失敗しました`);
      }
      payloads[type] = payload;
      texts[type] = payload.text || "";
      // F0無料枠で連続リクエストが集中しないよう、画像間に少し間隔を空ける。
      if (i < entries.length - 1) {
        setScanLog(`${label}の解析完了。次の画像まで待機中…`);
        await new Promise((resolve) => setTimeout(resolve, 1500));
      }
    }
    setScanText(texts);
    setAzureDebug(payloads);
    setAzureLastError("");

    // 出馬表を含む新規解析では前回レースの値を持ち越さず、列ずれ・残存値を防ぐ。
    if (payloads.race) { setActiveSavedRaceId(null); setResultEntryMode(false); setResultOrderInput(''); }
    let next = payloads.race ? [] : horses.map((h)=>({ ...h }));
    if (payloads.race) next = mergeAzureRaceTable(payloads.race, next);
    if (payloads.standard) next = mergeAzureIndexTable(payloads.standard, next, false);
    if (payloads.recent) next = mergeAzureIndexTable(payloads.recent, next, true);
    if (payloads.pace) parsePaceText(payloads.pace.text || "");
    if (payloads.comment) next = mergeAzureComments(payloads.comment, next);

    next = next
      .map(sanitizeHorseRecord)
      .filter((h)=>h.name || h.best || h.start || h.oikake || h.agari || h.comment || h.odds || h.jockey)
      .sort((a,b)=>Number(a.umaban||99)-Number(b.umaban||99));
    setHorses(next);
    return next.filter((h)=>h.name && h.name !== "馬名").length;
  };

  const analyzeScreenshots = async () => {
    const entries = Object.entries(scanFiles).filter(([,file])=>file);
    if (!entries.length) { flash("スクリーンショットを1枚以上選んでください"); return; }
    const onGitHubPages = typeof window !== "undefined" && /\.github\.io$/i.test(window.location.hostname);
    setScanBusy(true); setScanProgress(1); setScanLog(onGitHubPages ? "端末内OCRを準備しています…" : "Azure解析を準備しています…");
    try {
      let count;
      try {
        if (onGitHubPages) {
          count = await analyzeWithLocalOcr(entries);
          setScanLog(`${count}頭を端末内OCRで反映しました。読み違いだけ表で修正してください。`);
        } else {
          count = await analyzeWithAzure(entries);
          setScanLog(`${count}頭をAzure OCRで反映しました。読み違いだけ表で修正してください。`);
        }
      } catch (azureError) {
        console.warn("Azure OCR failed; falling back to local OCR", azureError);
        const azureMessage = azureError?.message || "設定を確認してください";
        setAzureLastError(azureMessage);
        setScanLog(`Azure解析に失敗したため端末内OCRへ切り替えます：${azureMessage}`);
        count = await analyzeWithLocalOcr(entries);
        setScanLog(`${count}頭を端末内OCRで反映しました。Azure設定も確認してください。`);
      }
      setActiveSavedRaceId(null);
      setResultEntryMode(false);
      setScanProgress(100);
      flash("スクショ解析が完了しました");
    } catch (error) {
      console.error(error);
      setScanLog(`解析に失敗しました: ${error?.message || "通信状態を確認してください"}`);
      flash("スクショ解析に失敗しました");
    } finally { setScanBusy(false); }
  };

  const downloadAzureDebug = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      azureError: azureLastError || null,
      scanText,
      azure: azureDebug,
    };
    const blob = new Blob([JSON.stringify(payload)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `nar-azure-debug-${Date.now()}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
    flash("Azure解析JSONを書き出しました");
  };

  const needsInsightIndex=desktopLayout?desktopInsightsOpen:horses.some(h=>mobileDetailIds.has(String(h.id)));
  const insightNameKey=JSON.stringify([...new Set(horses.map(h=>h.name||''))].sort());
  const horseInsightIndex = useMemo(() => needsInsightIndex?historyIndex(savedRaces,JSON.parse(insightNameKey)):new Map(), [savedRaces,needsInsightIndex,insightNameKey]);
  // ---- 馬データベース（保存済みレースから自動生成） ----
  // 別ストレージへ複製せず nar-saved-races を正本にするため、既存バックアップとの互換性を保つ。
  const normalizeHorseDbName = (v:any) => String(v || "").replace(/[\s　]+/g, "").trim();
  const horseDatabase = useMemo(() => {
    if (!horseDbOpen) return [];
    const map = new Map<string, any>();
    savedRaces.forEach((race:any) => {
      (race.horses || []).forEach((h:any) => {
        const name = normalizeHorseDbName(h.name);
        if (!name || !isUsableHorseName(name)) return;
        // 現行保存データには恒久的な馬IDがないため、馬名を主キーにする。
        const key = name;
        if (!map.has(key)) map.set(key, { key, name, starts:0, completed:0, wins:0, seconds:0, thirds:0, top3:0, marks:{}, tracks:{}, distances:{}, jockeys:{}, records:[] });
        const d = map.get(key);
        d.starts += 1;
        const f = num(h.finish);
        const completed = race.status === "completed";
        if (completed) {
          d.completed += 1;
          if (f === 1) d.wins += 1;
          if (f === 2) d.seconds += 1;
          if (f === 3) d.thirds += 1;
          if (f !== null && f >= 1 && f <= 3) d.top3 += 1;
        }
        const mark = String(h.mark || h._autoMark || "").trim();
        if (mark) d.marks[mark] = (d.marks[mark] || 0) + 1;
        const tr = String(race.track || "-"); d.tracks[tr] = (d.tracks[tr] || 0) + 1;
        const dk = `${race.track || "-"}${race.distance || "-"}m`; d.distances[dk] = (d.distances[dk] || 0) + 1;
        const jk = String(h.jockey || "").trim(); if (jk) d.jockeys[jk] = (d.jockeys[jk] || 0) + 1;
        d.records.push({
          raceId: race.id, savedAt: race.savedAt || race.updatedAt || "", track: race.track || "", raceNo: race.raceNo || race.raceName || "",
          distance: race.distance || "", going: race.going || "", paceType: race.paceType || "", status: race.status || "pending",
          finish: f !== null ? f : h.raceStatus || (completed ? "3着内登録なし" : "結果待ち"), mark,
          predictedScore: num(h.predictedScore ?? h._finalScore), odds: h.odds || "", ninki: h.ninki || "", jockey: h.jockey || "",
          runningStyle: h.runningStyle || "", recentIndex: num(h._recentIndex ?? h.avg5), best: num(h.best), avg5: num(h.avg5), dist: num(h.dist), course: num(h.course),
          sexAge: h.sexAge || "", weight: h.weight || "", bodyWeight: h.bodyWeight || "", bodyDiff: h.bodyDiff ?? ""
        });
      });
    });
    return Array.from(map.values()).map((d:any) => ({...d, records:d.records.sort((a:any,b:any)=>String(b.savedAt).localeCompare(String(a.savedAt)))})).sort((a:any,b:any)=>b.starts-a.starts || a.name.localeCompare(b.name,"ja"));
  }, [savedRaces,horseDbOpen]);
  const matchingHorseDb=useMemo(()=>horseDatabase.filter((d:any)=>!horseDbQuery.trim()||d.name.includes(horseDbQuery.trim())),[horseDatabase,horseDbQuery]);
  const horseDbWindow=databasePage(matchingHorseDb,horseDbPage);
  const selectedHorseDb:any = horseDatabase.find((d:any)=>d.key===horseDbSelected) || null;
  const downloadJsonFile = (filename:string, data:any) => {
    const blob = new Blob([JSON.stringify(data, null, 2)], {type:"application/json"});
    const url = URL.createObjectURL(blob); const a=document.createElement("a"); a.href=url; a.download=filename; document.body.appendChild(a); a.click(); a.remove(); URL.revokeObjectURL(url);
  };
  const exportHorseCard = (d:any) => downloadJsonFile(`nar-horse-${d.name}-${new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Tokyo"})}.json`, {type:"nar-ai-horse-card", version:1, exportedAt:new Date().toISOString(), horse:d});
  const exportAllHorseCards = () => downloadJsonFile(`nar-horse-database-${new Date().toLocaleDateString("sv-SE",{timeZone:"Asia/Tokyo"})}.json`, {type:"nar-ai-horse-database", version:1, exportedAt:new Date().toISOString(), horses:horseDatabase});

  // ---- JSON入出力 ----
  const doExport = () => {
    const data = currentState;
    setExportText(JSON.stringify(data, null, 2));
  };
  const doImportJson = () => {
    try {
      const data = JSON.parse(exportText);
      setActiveSavedRaceId(null); setResultEntryMode(false); setResultOrderInput('');
      if (data.horses) setHorses(data.horses);
      if (data.raceName !== undefined) setRaceName(data.raceName);
      if (data.raceNo !== undefined) setRaceNo(String(data.raceNo));
      if (data.track) setTrack(data.track);
      setSurface("ダート");
      if (data.distance !== undefined) setDistance(data.distance);
      if (data.going) setGoing(data.going);
      setRaceClass(data.raceClass||"");
      setPaceType(data.engineVersion===12 ? (data.paceType||'AUTO') : 'AUTO');
          setRaceDate(data.raceDate||'');setStartTime(data.startTime||'');setSourceName(data.sourceName||'');setSourceRaceId(data.sourceRaceId||'');setGomaAxis(normalizeGomaAxis(data.gomaAxis));setMarketOn(data.engineVersion===12&&!!data.marketOn);
      if (data.learningOn !== undefined) setLearningOn(data.learningOn);
      // Global learning state is restored only through a complete backup.


      if (data.weights) setWeights(validWeights(data.weights) ? data.weights : { best: 15, avg5: 50, dist: 15, course: 20 });
      if (data.agariBonus !== undefined) setAgariBonus(data.agariBonus);
      if (data.oddsOn !== undefined) setOddsOn(data.oddsOn);
      if (data.decayScale !== undefined) setDecayScale(data.decayScale);
      if (data.oddsStrength !== undefined) setOddsStrength(data.oddsStrength);
      flash("JSONを読み込みました");
    } catch (e) {
      flash("JSONの読み込みに失敗しました");
    }
  };
  const copyExport = async () => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(exportText);
      } else {
        const ta = document.createElement("textarea");
        ta.value = exportText; ta.style.position = "fixed"; ta.style.opacity = "0";
        document.body.appendChild(ta); ta.focus(); ta.select();
        const ok = document.execCommand("copy");
        ta.remove();
        if (!ok) throw new Error("copy failed");
      }
      flash("コピーしました");
    } catch (e) {
      flash("コピーできません。長押ししてコピーしてください");
    }
  };

  // ---- 地方競馬専用スコア計算 ----
  // タイム指数を主役にし、近5走は「今回と同じ会場×距離」を最優先する。
  const wSum = weights.best + weights.avg5 + weights.dist + weights.course || 1;

  const sampleStrength = (n:number) => n<10?0:n<30?0.10:n<60?0.25:n<120?0.40:0.60;

  const globalForPrediction=useMemo(()=>replayLearning(learningRaces).learned,[learningRaces]);

  const jockeyLearning = useMemo(() => {
    const exact = new Map();
    const venue = new Map();
    const add = (map, key, top3, win, upset, favMiss) => {
      const st = map.get(key) || { n:0, top3:0, win:0, upset:0, favMiss:0 };
      st.n += 1; st.top3 += Number(top3); st.win += Number(win);
      st.upset += upset ? 1 : 0; st.favMiss += favMiss ? 1 : 0;
      map.set(key, st);
    };
    learningRaces.filter((r)=>r.status === "completed" && (r.horses||[]).filter((h)=>{const f=num(h.finish); return f!==null && f>=1 && f<=3;}).length === 3).forEach((r) => {
      const actual = (r.horses||[]).filter((h)=>{const f=num(h.finish); return f!==null && f>=1 && f<=3;});
      const top3 = new Set(actual.map((h)=>String(h.id || h.umaban)));
      const winner = actual.find((h)=>Number(h.finish) === 1);
      (r.horses || []).forEach((h) => {
        if (!h.jockey) return;
        const id = String(h.id || h.umaban);
        const isTop3 = top3.has(id);
        const isWin = !!winner && String(winner.id || winner.umaban) === id;
        const pop = num(h.ninki);
        const upset = isTop3 && pop !== null && pop >= 6;
        const favMiss = !isTop3 && pop !== null && pop <= 2;
        const expectedPlace=Number(h._placeRate)||3/Math.max(3,r.horses.length);const expectedWin=Number(h._winRate)||1/Math.max(1,r.horses.length);
        add(exact, `${r.track}|${r.distance}|${h.jockey}`, Number(isTop3)-expectedPlace+.30, Number(isWin)-expectedWin+.10, false, false);
        add(venue, `${r.track}|${h.jockey}`, Number(isTop3)-expectedPlace+.30, Number(isWin)-expectedWin+.10, false, false);
      });
    });
    const score = (st) => {
      if (!st || st.n < 5) return { adj:0, n:st?.n || 0 };
      const f = sampleStrength(st.n);
      const top3Rate = st.top3 / st.n;
      const winRate = st.win / st.n;
      const raw = (top3Rate - 0.30) * 8 + (winRate - 0.10) * 6 + (st.upset / st.n) * 2.5 - (st.favMiss / st.n) * 1.5;
      return { adj: clamp(raw * f, -3.8, 3.8), n: st.n };
    };
    return { exact, venue, score };
  }, [learningRaces]);

  const styleLearning = useMemo(() => {
    const map = new Map();
    const add = (key, style, top3) => {
      if (!style) return;
      const bucket = map.get(key) || {};
      const st = bucket[style] || { n:0, top3:0 };
      st.n += 1; st.top3 += Number(top3); bucket[style] = st; map.set(key, bucket);
    };
    learningRaces.filter((r)=>r.status === "completed" && (r.horses||[]).filter((h)=>{const f=num(h.finish); return f!==null && f>=1 && f<=3;}).length === 3).forEach((r)=>{
      const actual = (r.horses||[]).filter((h)=>{const f=num(h.finish); return f!==null && f>=1 && f<=3;});
      const top3 = new Set(actual.map((h)=>String(h.id || h.umaban)));
      (r.horses || []).forEach((h)=>add(`${r.track}|${r.distance}`, h.runningStyle || "", Number(top3.has(String(h.id || h.umaban)))-(Number(h._placeRate)||3/Math.max(3,r.horses.length))+.30));
    });
    return map;
  }, [learningRaces]);

  // ---- 会場×距離ごとの専用学習 ----
  // 保存済み結果は一切書き換えず、完了レースから毎回読み取り専用で再計算する。
  // サンプルが少ない条件は全体学習を優先し、10Rで50%、20R以上で80%〜100%まで専用値を強める。
  const courseDistanceLearning = useMemo(() => {
    const byCondition = new Map();
    const completed = learningRaces.filter((r:any) => r.status === "completed" && (r.horses || []).filter((h:any) => {
      const f = num(h.finish); return f !== null && f >= 1 && f <= 3;
    }).length === 3);

    const mean = (xs:number[]) => xs.length ? xs.reduce((a,b)=>a+b,0) / xs.length : 0;
    const localDelta = (topValues:number[], otherValues:number[]) => {
      if (!topValues.length || !otherValues.length) return 0;
      const a = mean(topValues), b = mean(otherValues);
      const all = [...topValues, ...otherValues];
      const mu = mean(all);
      const variance = all.reduce((sum,v)=>sum+(v-mu)*(v-mu),0) / Math.max(1, all.length - 1);
      const sd = Math.sqrt(variance);
      const effect = Math.abs(a-b) / Math.max(sd, 4);
      if (effect < 0.18) return 0;
      const magnitude = clamp(0.01 + effect * 0.012, 0.01, 0.04);
      return a > b ? magnitude : -magnitude;
    };

    completed.forEach((r:any) => {
      const key = `${normalizeTrackName(r.track)}|${normalizeDistanceValue(r.distance)}`;
      const current = byCondition.get(key) || { n:0, learned:{...DEFAULT_LEARNED} };
      const horses = (r.horses || []).map((h:any) => ({...h}));
      const scored = horses.filter((h:any)=>num(h.predictedScore)!==null).sort((a:any,b:any)=>num(b.predictedScore)-num(a.predictedScore));
      const predRank = new Map(scored.map((h:any,i:number)=>[String(h.id || h.umaban), i+1]));
      const top3 = horses.filter((h:any)=>{ const f=num(h.finish); return f!==null && f>=1 && f<=3; });
      const topIds = new Set(top3.map((h:any)=>String(h.id || h.umaban)));
      const others = horses.filter((h:any)=>!topIds.has(String(h.id || h.umaban)));
      if (top3.length < 3 || !others.length) return;

      const getters:any = factorGetters(r.paceType||'AUTO');
      const next = {...current.learned};
      Object.entries(getters).forEach(([factor,getter]:any) => {
        const tv = top3.map((h:any)=>getter(h)).filter((v:any)=>typeof v==='number'&&Number.isFinite(v));
        const ov = others.map((h:any)=>getter(h)).filter((v:any)=>typeof v==='number'&&Number.isFinite(v));
        const d = localDelta(tv, ov);
        if (!d) return;
        next[factor] = Number(clamp(Number(next[factor] ?? 1) + d, 0.65, 1.35).toFixed(4));
      });
      byCondition.set(key, { n: current.n + 1, learned: next });
    });
    return byCondition;
  }, [learningRaces]);

  const currentCourseLearning = useMemo(() => {
    const local = courseDistanceLearning.get(`${normalizeTrackName(track)}|${normalizeDistanceValue(distance)}`) || { n:0, learned:{...DEFAULT_LEARNED} };
    const strength = sampleStrength(local.n);
    const effective:any = {};
    Object.keys(DEFAULT_LEARNED).forEach((k) => {
      const g = Number(globalForPrediction[k] ?? 1);
      const l = Number(local.learned[k] ?? 1);
      effective[k] = Number((g * (1 - strength) + l * strength).toFixed(4));
    });
    return { n: local.n, strength, local: local.learned, effective };
  }, [courseDistanceLearning, track, distance, globalForPrediction]);

  const effectiveLearned = currentCourseLearning.effective;

  const resultTop3Of = (race:any) => (race?.horses||[])
    .filter((h:any)=>{ const f=num(h.finish); return f!==null && f>=1 && f<=3; })
    .sort((a:any,b:any)=>num(a.finish)-num(b.finish));

  // ---- 中央転入馬の専用学習 ----
  // 保存済みレースは変更せず、過去結果から「中央転入後の何戦目か」ごとのズレだけを読み取り学習する。
  // 1戦目=地方実績0、2戦目=地方1走、3戦目=地方2走。4戦目以降は通常の地方馬ロジックへ移行。
  const centralTransferLearning = useMemo(() => {
    try {
    const global = new Map();
    const exact = new Map();
    const expectedTop3 = (rank) => {
      const table = [0,0.56,0.46,0.37,0.29,0.23,0.18,0.14,0.11,0.09,0.075,0.06,0.05,0.04,0.03,0.025];
      return table[Math.min(15, Math.max(1, Number(rank)||15))] ?? 0.025;
    };
    const add = (map, key, residual) => {
      const st = map.get(key) || { n:0, sum:0 };
      st.n += 1; st.sum += residual; map.set(key, st);
    };
    learningRaces.filter((r:any)=>r.status === "completed" && resultTop3Of(r).length === 3).forEach((r:any) => {
      const scored = orderedPrediction(r.horses || []);
      const rankMap = new Map(scored.map((h:any,i:number)=>[String(h.id || h.umaban), i+1]));
      (r.horses || []).forEach((h:any) => {
        const runs = Array.isArray(h.recentRuns) ? h.recentRuns.slice(0,5) : [];
        const jra = runs.filter((x:any)=>x?.source === "JRA" || JRA_TRACKS.includes(x?.track)).length;
        const nar = runs.filter((x:any)=>finite(x?.index)!==null && !(x?.source === "JRA" || JRA_TRACKS.includes(x?.track))).length;
        if (!jra || nar >= 3) return;
        const knownStarts=finite(h.narStartsSinceTransfer);const stage=knownStarts!==null?knownStarts+1:nar+1;if(stage<1||stage>3)return;
        const rank = rankMap.get(String(h.id || h.umaban));
        if (!rank) return;
        const f = num(h.finish);
        const actual = f !== null && f >= 1 && f <= 3 ? 1 : 0;
        const residual = (actual - expectedTop3(rank)) * 3.0;
        add(global, String(stage), residual);
        add(exact, `${r.track}|${r.distance}|${stage}`, residual);
      });
    });
    const score = (trackName, dist, stage) => {
      const e = exact.get(`${trackName}|${dist}|${stage}`);
      const g = global.get(String(stage));
      const statAdj = (st:any) => !st?.n ? 0 : clamp((st.sum / st.n) * sampleStrength(st.n), -2.5, 2.5);
      if (e?.n >= 5) {
        const ef = sampleStrength(e.n);
        const exactRaw = e.sum / e.n;
        const globalAdj = statAdj(g);
        return { adj: clamp(exactRaw * ef + globalAdj * (1-ef), -2.5, 2.5), n:e.n, globalN:g?.n || 0 };
      }
      return { adj: statAdj(g), n:e?.n || 0, globalN:g?.n || 0 };
    };
    return { global, exact, score };

    } catch (e) {
      console.warn("centralTransferLearning fallback", e);
      return {
        global: new Map(),
        exact: new Map(),
        score: (_trackName:any, _dist:any, _stage:any) => ({ adj:0, n:0, globalN:0 }),
      };
    }
  }, [learningRaces]);

  const recentConditionMeta = (horse) => {
    const asOf=Math.min(Date.now(),scheduledStart?Date.parse(scheduledStart):raceDate?Date.parse(raceDate+'T00:00:00+09:00'):Date.now());
    const runs = (Array.isArray(horse.recentRuns)?horse.recentRuns:[]).filter(r=>!r.date&&!r.raceDate||Date.parse((r.date||r.raceDate)+'T00:00:00+09:00')<asOf).slice(0,5);
    const targetDistance = normalizeDistanceValue(distance);
    const recency = [1.45, 1.22, 1.05, 0.88, 0.72];
    const jraCount = runs.filter((r) => r?.source === "JRA" || JRA_TRACKS.includes(r?.track)).length;
    const narCount = runs.filter((r) => finite(r?.index)!==null && !(r?.source === "JRA" || JRA_TRACKS.includes(r?.track))).length;
    const knownNarStarts=finite(horse.narStartsSinceTransfer);
    const transferStage = knownNarStarts!==null ? (knownNarStarts<3?knownNarStarts+1:4) : jraCount >= 1 && narCount <= 2 ? narCount + 1 : (jraCount >= 1 ? 4 : 0);
    let totalW = 0, total = 0, sameCount = 0;
    let jraW = 0, jraTotal = 0, narW = 0, narTotal = 0;
    const scores = [];
    let currentVenueRuns = 0, usableCount=0, undatedCount=0;
    const comparable=runs.filter(r=>num(r.index)!==null&&(!r.surface||r.surface===surface));
    const dateMode=comparable.length>0&&comparable.every(r=>r.date||r.raceDate);
    runs.forEach((r, i) => {
      const idx = num(r.index);
      if (idx === null || (r.surface && r.surface!==surface)) return;
      usableCount++;if(!r.date&&!r.raceDate)undatedCount++;
      const rd = normalizeDistanceValue(r.distance);
      const sameVenue = sameTrackName(r.track, track);
      const sameDistance = targetDistance > 0 && rd === targetDistance;
      const nearDistance = targetDistance > 0 && Math.abs(rd - targetDistance) <= 200;
      const isJra = r.source === "JRA" || JRA_TRACKS.includes(r.track);
      if (sameVenue) currentVenueRuns += 1;
      let cond = 0.68;
      if (sameVenue && sameDistance) { cond = 1.75; sameCount += 1; }
      else if (sameVenue && nearDistance) cond = 1.35;
      else if (sameVenue) cond = 1.10;
      else if (!isJra && sameDistance) cond = 1.00;
      else if (!isJra && nearDistance) cond = 0.86;
      else if (isJra && r.surface !== "芝" && sameDistance) cond = 0.96;
      else if (isJra && r.surface !== "芝" && nearDistance) cond = 0.86;
      else if (isJra && r.surface !== "芝") cond = 0.70;
      else if (isJra && r.surface === "芝" && sameDistance) cond = 0.48;
      else if (isJra && r.surface === "芝") cond = 0.36;

      // 転入2・3戦目は実際に走った地方レースを急速に重くし、中央指数の影響を段階的に下げる。
      if (transferStage === 2) cond *= isJra ? 0.78 : 1.24;
      else if (transferStage === 3) cond *= isJra ? 0.56 : 1.46;

      const dated=r.date||r.raceDate;const age=dated?Math.max(0,(asOf-Date.parse(dated+'T00:00:00+09:00'))/86400000):null;
      const decay=!dateMode||age===null?1:Math.pow(.5,age/(Math.max(1,decayScale)*7));
      const w = recency[i] * cond * decay;
      total += idx * w; totalW += w; scores.push(idx);
      if (isJra) { jraTotal += idx * w; jraW += w; } else { narTotal += idx * w; narW += w; }
    });
    const hadRuns=Array.isArray(horse.recentRuns)&&horse.recentRuns.length>0;
    const weighted = totalW > 0 ? total / totalW : hadRuns ? null : num(horse.avg5);
    const jraWeighted = jraW > 0 ? jraTotal / jraW : null;
    const narWeighted = narW > 0 ? narTotal / narW : null;
    const mean = scores.length ? scores.reduce((a,b)=>a+b,0)/scores.length : null;
    const sd = mean === null ? null : Math.sqrt(scores.reduce((a,b)=>a+(b-mean)**2,0)/scores.length);
    const stabilityAdj = scores.length < 3 || sd === null ? 0 : clamp((8 - sd) * 0.10, -1.8, 0.8);
    const sameConditionAdj = sameCount >= 3 ? 1.4 : sameCount === 2 ? 0.9 : sameCount === 1 ? 0.4 : 0;
    const isJraTransfer = transferStage >= 1 && transferStage <= 3;
    return { runs, hadRuns, dateMode:dateMode?'date':'order-only', transferStageInferred:knownNarStarts===null, usableCount, undatedCount, weighted, jraWeighted, narWeighted, sd, stabilityAdj, sameCount, sameConditionAdj, isJraTransfer, transferStage, jraCount, narCount, currentVenueRuns };
  };

  // ---- 実通過順位ベースの脚質プロファイル ----
  const effectiveStyleOf = (horse:any) => {
    const styles:any = { "逃":0, "先":0, "差":0, "追":0 };
    const runs = Array.isArray(horse?.recentPositions) ? horse.recentPositions.slice(0,5) : [];
    runs.forEach((r:any,i:number) => {
      const ps=(Array.isArray(r.positions)?r.positions:[]).map((x:any)=>Number(x)).filter((x:number)=>Number.isFinite(x)&&x>0);
      if(!ps.length) return;
      const fs=Math.max(6, Number(r.fieldSize)||Math.max(...ps,12));
      const early=ps[0], ratio=early/fs;
      const style=early===1||ratio<=0.14?"逃":ratio<=0.36?"先":ratio<=0.68?"差":"追";
      const cond=sameTrackDistance(r.track,r.distance,track,distance)?2.20:sameTrackName(r.track,track)?1.45:sameDistanceValue(r.distance,distance)?1.15:0.85;
      const rec=[1.55,1.30,1.10,0.94,0.80][i]||0.75; styles[style]+=cond*rec;
    });
    const explicit=String(horse?.runningStyle||"");
    if(Object.prototype.hasOwnProperty.call(styles,explicit)) styles[explicit]+=0.75;
    const ordered=Object.entries(styles).sort((a:any,b:any)=>Number(b[1])-Number(a[1]));
    const total=ordered.reduce((a:any,x:any)=>a+Number(x[1]),0);
    if(!total) return { style:explicit, confidence:0, probabilities:styles, evidence:0 };
    const top:any=ordered[0], second:any=ordered[1]; let style=String(top[0]);
    if(Number(second?.[1]||0)/Math.max(0.001,Number(top[1]))>=0.86 && [style,String(second?.[0])].some(x=>x==="逃"||x==="先") && [style,String(second?.[0])].some(x=>x==="差"||x==="追")) style="自在";
    const probs:any={}; Object.entries(styles).forEach(([k,v]:any)=>probs[k]=Number(v)/total);
    return { style, confidence:Math.round(Number(top[1])/total*100), probabilities:probs, evidence:runs.length };
  };

  // ---- 会場×距離ごとのAI信頼度 ----
  const conditionReliability = useMemo(() => {
    const rows=learningRaces.filter(r=>learningCompatible(r.predictionLock,predictionBuild)).filter((r:any)=>r.status==="completed" && sameTrackDistance(r.track,r.distance,track,distance) && resultTop3Of(r).length===3);
    let n=0, win=0, place=0, favWin=0, favN=0;
    rows.forEach((r:any)=>{
      const ordered=orderedPrediction(r.horses || []);
      if(!ordered.length)return; n++; const f=num(ordered[0].finish); if(f===1)win++; if(f!==null&&f<=3)place++;
      const fav=(r.horses||[]).find((h:any)=>num(h.ninki)===1); if(fav){favN++; if(num(fav.finish)===1)favWin++;}
    });
    const winRate=n?win/n:0, placeRate=n?place/n:0, favWinRate=favN?favWin/favN:0; let shrink=1;
    if(n>=8){ if(winRate<0.18||placeRate<0.42)shrink=0.62; else if(winRate<0.23||placeRate<0.50)shrink=0.76; else if(winRate<0.28||placeRate<0.56)shrink=0.88; }
    return {n,winRate,placeRate,favWinRate,shrink};
  },[learningRaces,track,distance]);

  // ---- ◎/○の最終順位補正 ----
  // 保存済み結果から「素点1位・2位のどちらが実際に勝ちやすかったか」を学習する。
  // 全体傾向と会場×距離傾向をサンプル数に応じて縮小し、最大でも小幅な補正に留める。
  const headRankCalibration = useMemo(() => {
    const make = () => ({ n:0, win1:0, win2:0, place1:0, place2:0 });
    const global = make();
    const exact = make();
    const consume = (r:any, st:any) => {
      const actual = resultTop3Of(r);
      if (actual.length < 3) return;
      const pred = orderedPrediction(r.horses || []);
      if (pred.length < 2) return;
      const winner = actual.find((h:any)=>num(h.finish)===1);
      const ids = new Set(actual.map((h:any)=>String(h.id || h.umaban)));
      st.n += 1;
      if (winner && String(pred[0].id||pred[0].umaban) === String(winner.id||winner.umaban)) st.win1 += 1;
      if (winner && String(pred[1].id||pred[1].umaban) === String(winner.id||winner.umaban)) st.win2 += 1;
      if (ids.has(String(pred[0].id||pred[0].umaban))) st.place1 += 1;
      if (ids.has(String(pred[1].id||pred[1].umaban))) st.place2 += 1;
    };
    learningRaces.filter(r=>learningCompatible(r.predictionLock,predictionBuild)).filter((r:any)=>r.status==='completed').forEach((r:any)=>{
      consume(r, global);
      if (String(r.track||'')===String(track||'') && String(r.distance||'')===String(distance||'')) consume(r, exact);
    });
    const diffScore = (st:any) => {
      if (!st.n) return 0;
      const w1=st.win1/st.n, w2=st.win2/st.n;
      const p1=st.place1/st.n, p2=st.place2/st.n;
      return (w2-w1)*5.0 + (p2-p1)*0.9;
    };
    const gStrength = sampleStrength(global.n);
    const eStrength = sampleStrength(exact.n);
    const combined = diffScore(global)*gStrength*(1-eStrength) + diffScore(exact)*eStrength;
    const swapBias = clamp(combined, -1.25, 1.25);
    return {
      global, exact, swapBias,
      adjust: (rawRank:number) => rawRank===1 ? -swapBias/2 : rawRank===2 ? swapBias/2 : 0,
    };
  }, [learningRaces, track, distance]);

  // ---- ▲△☆のヒモ候補補正 ----
  // ◎○は一切動かさず、3番手以下だけを過去結果から再順位付けする。
  // 人気は能力評価へ直結させず「AI順位より市場支持が明確に強い馬をヒモで拾う」ための弱い補助信号としてだけ使う。
  // 中央転入もここでは頭へ上げず、1〜3戦目の3着内実績を△☆候補にだけ反映する。
  const himoLearning = useMemo(() => {
    const global = new Map<string,{n:number,sum:number}>();
    const exact = new Map<string,{n:number,sum:number}>();
    const rankStats = new Map<number,{n:number,top3:number}>();
    const observations:any[] = [];

    const transferStageOf = (h:any) => {
      const stored = Number(h?._recentMeta?.transferStage || 0);
      if (stored >= 1 && stored <= 3) return stored;
      const runs = Array.isArray(h?.recentRuns) ? h.recentRuns.slice(0,5) : [];
      const jra = runs.filter((x:any)=>x?.source === "JRA" || JRA_TRACKS.includes(x?.track)).length;
      const nar = runs.filter((x:any)=>finite(x?.index)!==null && !(x?.source === "JRA" || JRA_TRACKS.includes(x?.track))).length;
      return jra >= 1 && nar <= 2 ? nar + 1 : 0;
    };
    const signBucket = (v:any) => {
      const x = Number(v || 0);
      return x < -0.25 ? "neg" : x > 0.25 ? "pos" : "mid";
    };
    const featureBuckets = (h:any, rawRank:number) => {
      const same = Number(h?._recentMeta?.sameCount || 0);
      const sameBucket = same <= 0 ? "0" : same === 1 ? "1" : same === 2 ? "2" : "3+";
      const pop = marketOn ? num(h?.ninki) : null;
      let popBucket = "unknown";
      if (pop !== null) {
        const gap = pop - rawRank;
        popBucket = gap <= -4 ? "much_more" : gap <= -2 ? "more" : gap <= 1 ? "same" : gap <= 3 ? "less" : "much_less";
      }
      return [
        ["pop", popBucket],
        ["transfer", String(transferStageOf(h))],
        ["style", signBucket(h?._styleCourseAdj)],
        ["recent", signBucket(h?._recentAdj)],
        ["jockey", signBucket(h?._jockeyLearnAdj)],
        ["form", signBucket(h?._formAdj)],
        ["same", sameBucket],
      ];
    };
    const add = (map:Map<string,{n:number,sum:number}>, key:string, residual:number) => {
      const st = map.get(key) || { n:0, sum:0 };
      st.n += 1; st.sum += residual; map.set(key, st);
    };

    const completed = learningRaces.filter(r=>learningCompatible(r.predictionLock,predictionBuild)).filter((r:any)=>r.status === "completed" && resultTop3Of(r).length === 3);
    completed.forEach((r:any) => {
      const ordered = orderedPrediction(r.horses || []);
      const fallbackRank = new Map(ordered.map((h:any,i:number)=>[String(h.id || h.umaban), i+1]));
      (r.horses || []).forEach((h:any) => {
        let rr = num(h._rank);
        if (rr === null || rr < 1) rr = fallbackRank.get(String(h.id || h.umaban)) || null;
        if (rr === null || rr < 3 || rr > 10) return;
        const f = num(h.finish);
        const top3 = f !== null && f >= 1 && f <= 3 ? 1 : 0;
        const st = rankStats.get(rr) || { n:0, top3:0 };
        st.n += 1; st.top3 += top3; rankStats.set(rr, st);
        observations.push({ r, h, rr, top3 });
      });
    });

    observations.forEach(({r,h,rr,top3}:any) => {
      const base = rankStats.get(rr);
      const expected = base?.n ? base.top3 / base.n : 0.18;
      const residual = top3 - expected;
      featureBuckets(h, rr).forEach(([name,bucket]) => {
        add(global, `${name}|${bucket}`, residual);
        add(exact, `${r.track}|${r.distance}|${name}|${bucket}`, residual);
      });
    });

    const factorWeight:any = { pop:5.0, transfer:2.0, style:1.2, recent:0.8, jockey:0.8, form:0.5, same:0.5 };
    const bucketValue = (name:string, bucket:string) => {
      const g = global.get(`${name}|${bucket}`);
      const gValue = g?.n ? (g.sum / g.n) * sampleStrength(g.n) : 0;
      const e = exact.get(`${track}|${distance}|${name}|${bucket}`);
      const eStrength = sampleStrength(e?.n || 0);
      const eValue = e?.n ? e.sum / e.n : 0;
      return gValue * (1 - eStrength) + eValue * eStrength;
    };
    const adjust = (h:any, rawRank:number) => {
      if(completed.length<30)return 0;
      if (rawRank < 3 || rawRank > 10) return 0;
      let raw = 0;
      featureBuckets(h, rawRank).forEach(([name,bucket]) => { raw += bucketValue(name, bucket) * Number(factorWeight[name] || 0); });
      // 直近データで時系列バックテストし、過剰入替を避けるため半分だけ反映。最大±0.95点。
      return clamp(raw * 0.50, -0.95, 0.95);
    };
    return { adjust, samples: observations.length };
  }, [learningRaces, track, distance, marketOn]);

  const modelComputed = useMemo(() => {
    const calculate = (modelWeights: any, opt: any = {}) => {
    const paceMode = opt.paceType ?? paceType; // 比較候補用。opt未指定なら従来どおり
    const parsed = horses.map((h) => {
      const recentMeta = recentConditionMeta(h);
      const styleProfile = effectiveStyleOf(h);
      return {
        ...h, _inputStyle:h.runningStyle, runningStyle: styleProfile.style || h.runningStyle || "", _styleProfile: styleProfile,
        _best: (recentMeta.hadRuns&&!recentMeta.usableCount)||(h.recentRuns?.some(r=>r.surface&&r.surface!==surface)&&h.bestSurface!==surface) ? null : num(h.best), _start: num(h.start), _oikake: num(h.oikake), _agari: num(h.agari),
        _avg5: recentMeta.hadRuns&&!recentMeta.usableCount ? null : num(h.avg5), _dist: num(h.dist), _course: num(h.course), _r3: num(h.r3), _r2: num(h.r2), _r1: num(h.r1),
        _odds: num(h.odds), _jockeyIndex: observed(h,'jockeyIndex'), _bodyChange: observed(h,'bodyChange'), _groundFit:observed(h,'groundFit'), _classFit:observed(h,'classFit'), _gateFit:observed(h,'gateFit'), _pedigreeFit:observed(h,'pedigreeFit'), _condition:observed(h,'condition'), _paceForecast: num(h.paceForecast), _recentMeta: recentMeta,
      };
    });

    const paceForecast = estimatePace(parsed);
    const avgOf = (key) => {
      const vals = parsed.map((h) => h[key]).filter((v) => v !== null && Number.isFinite(v));
      return vals.length ? vals.reduce((a,b)=>a+b,0)/vals.length : null;
    };
    const raceAvg = {
      start: avgOf("_start"), oikake: avgOf("_oikake"), forecast: avgOf("_paceForecast"),
      recent: (()=>{ const v=parsed.map((h)=>h._recentMeta.weighted).filter((x)=>x!==null && Number.isFinite(x)); return v.length?v.reduce((a,b)=>a+b,0)/v.length:null; })(),
      narRecent: (()=>{ const v=parsed.filter((h)=>!h._recentMeta.isJraTransfer).map((h)=>h._recentMeta.weighted).filter((x)=>x!==null && Number.isFinite(x)); return v.length?v.reduce((a,b)=>a+b,0)/v.length:null; })(),
      oddsLog: (()=>{ const v=parsed.filter((h)=>h._odds && h._odds>0).map((h)=>Math.log(h._odds)); return v.length?v.reduce((a,b)=>a+b,0)/v.length:null; })(),
    };

    return parsed.map((h) => {
      const recentIndex = h._recentMeta.weighted;
      const core=scoreParts({...h,best:h._best,avg5:h._avg5},recentIndex,modelWeights,{surface,asOf:Math.min(Date.now(),scheduledStart?Date.parse(scheduledStart):Date.now()),halfLifeWeeks:decayScale*2});
      const distVal=h._dist, courseVal=h._course;
      const base=nonStarter(h)?null:core.base;

      // 近5走は安定性、同場同距離の本数、直近の上向きを追加評価。
      let recentAdj = h._recentMeta.stabilityAdj + h._recentMeta.sameConditionAdj;
      if (h._r1 !== null && h._r3 !== null) recentAdj += clamp((h._r1 - h._r3) * 0.045, -1.5, 1.5);

      // 中央転入馬は専用処理。JRA所属というだけでは加点せず、ダート同距離の能力差と
      // 保存162R以降の実績から学んだ「転入何戦目か」のズレを使う。4戦目以降は通常馬扱い。
      let transferAdj = 0;
      let transferLearn = { adj:0, n:0, globalN:0 };
      if (h._recentMeta.isJraTransfer) {
        const stage = h._recentMeta.transferStage;
        transferLearn = centralTransferLearning.score(track, distance, stage);
        const baseline = raceAvg.narRecent ?? raceAvg.recent;
        const centralIndex = h._recentMeta.jraWeighted;
        let abilityAdj = 0;
        if (centralIndex !== null && baseline !== null) {
          const gap = centralIndex - baseline;
          // 明確な能力差だけを評価。小差は中央所属ボーナスにしない。
          if (gap >= 6) abilityAdj = clamp((gap - 6) * 0.10, 0, 2.4);
          else if (gap <= -6) abilityAdj = clamp((gap + 6) * 0.07, -1.5, 0);
        }
        const uncertainty = stage === 1 ? -0.35 : stage === 2 ? -0.10 : 0;
        transferAdj = clamp(abilityAdj + transferLearn.adj + uncertainty, -3.2, 3.8);
      }

      // 展開はタイム指数より弱く。ダート短距離のスタート/追走だけ少し強める。
      let paceAdj = 0;
      if (base !== null) {
        if (h._start !== null && raceAvg.start !== null) paceAdj += (h._start - raceAvg.start) * 0.075;
        if (h._oikake !== null && raceAvg.oikake !== null) paceAdj += (h._oikake - raceAvg.oikake) * 0.055;
        paceAdj += paceExpected(h._styleProfile,paceMode,paceForecast,STYLE_PACE_SCORE)*0.55;
        if (paceMode!=='AUTO' && h._paceForecast !== null && raceAvg.forecast !== null) paceAdj += clamp((raceAvg.forecast - h._paceForecast) * 0.45, -1.2, 1.2);
      }

      paceAdj *= learningOn ? effectiveLearned.pace : 1;
      if (opt.noPace) paceAdj = 0; // 比較候補「展開補正なし」

      // 保存結果から「騎手×会場×距離」を学習。少数サンプルではほぼ動かさない。
      const exactSt = jockeyLearning.exact.get(`${track}|${distance}|${h.jockey}`);
      const venueSt = jockeyLearning.venue.get(`${track}|${h.jockey}`);
      let learnedJockey = jockeyLearning.score(exactSt);
      if (learnedJockey.n < 5) {
        const fallback = jockeyLearning.score(venueSt);
        learnedJockey = { adj: fallback.adj * 0.65, n: fallback.n };
      }
      const manualJockeyAdj = h._jockeyIndex === null ? 0 : clamp((h._jockeyIndex - 50) / 28, -1.5, 1.5);
      const jockeyAdj = (learnedJockey.adj + manualJockeyAdj) * (learningOn ? effectiveLearned.jockey : 1);

      // 会場×距離の脚質傾向も結果から学習。脚質データが無いレースでは補正ゼロ。
      let styleCourseAdj = 0;
      if (h.runningStyle) {
        const bucket = styleLearning.get(`${track}|${distance}`) || {};
        const st = bucket[h.runningStyle];
        if (st?.n >= 10) {
          const f = sampleStrength(st.n);
          styleCourseAdj = clamp(((st.top3 / st.n) - 0.30) * 5 * f, -1.6, 1.6);
        }
      }

      // 南関4場+門別+園田でコメント/調教を補助評価。未入力なら完全に0点（減点もしない）。
      const canUseComments = COMMENT_TRAINING_TRACKS.includes(track);
      const hasTraining = canUseComments && observed(h,'trainingScore')!==null;
      const hasComment = canUseComments && !!String(h.comment || "").trim();
      const training100 = hasTraining ? observed(h,'trainingScore') : null;
      const comment100 = hasComment ? scoreCommentText(h.comment || "") : null;
      const trainingAdj = training100 === null ? 0 : clamp((training100 - 70) / 7, -2.8, 3.2) * (learningOn ? effectiveLearned.training : 1);
      const commentAdj = comment100 === null ? 0 : clamp((comment100 - 55) / 10, -2.2, 2.8) * (learningOn ? effectiveLearned.comment : 1);
      let layoffAdj = 0;
      if (hasComment && /久々|休み明け|放牧明け/.test(String(h.comment || ""))) {
        layoffAdj = /好仕上がり|仕上がり.*(?:良|順調)|状態.*上向/.test(String(h.comment || "")) ? 0.15 : -0.45;
      }

      const bodyAdj = 0; // v12.7: no body-mass updates required or scored.

      // 近走内容等は補助評価。タイム指数を上回らないよう最大でも小幅補正に留める。
      let formAdj = 0;
      if (Number.isFinite(h.layoffWeeks) && h.layoffWeeks >= 12) formAdj -= h.layoffWeeks >= 20 ? 0.75 : 0.40;
      if (h.jockeyChange && learnedJockey.adj > 0) formAdj += clamp(learnedJockey.adj * 0.30, 0, 0.45);
      if (h.courseRecord) {
        const cr = h.courseRecord;
        const starts = cr.win + cr.second + cr.third + cr.other;
        if (starts >= 5) {
          const top3Rate = (cr.win + cr.second + cr.third) / starts;
          formAdj += clamp((top3Rate - 0.22) * 2.2, -0.55, 0.75) * sampleStrength(starts);
        }
      }

      // 船橋専用の距離別補正は廃止（2026-12-07）。保存済み船橋56Rの検証で、補正を外しても
      // ◎・3着内・全捕捉がすべて不変＝順位に一度も影響していないことを確認した。
      // _funabashiAdj / _funabashiReason の項目自体は保存形式の互換のため0のまま残す。
      let funabashiAdj = 0;
      let funabashiReason = "";

      // オッズは「予想」ではなく市場とのズレ検出が主。スコア補正は有効時でも小さくする。
      const oddsBonus = 0; // Legacy export field. Market use is controlled solely by marketOn.

      const coreKnown = [h._best, recentIndex ?? h._avg5, h._dist, h._course].filter((v)=>v!==null).length;
      const reliabilityAdj = base === null ? 0 : -(4-coreKnown)*0.22;
      const manualFactors={ground:h._groundFit,classFit:h._classFit,gate:h._gateFit,pedigree:h._pedigreeFit,condition:h._condition};
      const suitabilityAdj=Object.entries(manualFactors).reduce((a,[k,v])=>a+(v===null?0:clamp((Number(v)-50)*.025,-.75,.75)*(learningOn?effectiveLearned[k]:1)),0);
      const rawContextAdj = clamp(suitabilityAdj + recentAdj + transferAdj + paceAdj + jockeyAdj + styleCourseAdj + trainingAdj + commentAdj + layoffAdj + bodyAdj + formAdj + reliabilityAdj + funabashiAdj, -10, 10);
      const contextAdj = rawContextAdj * conditionReliability.shrink;
      const rawSum=recentAdj+transferAdj+paceAdj+jockeyAdj+styleCourseAdj+trainingAdj+commentAdj+layoffAdj+bodyAdj+formAdj+reliabilityAdj+funabashiAdj+suitabilityAdj;
      const contextScale=(rawSum?rawContextAdj/rawSum:1)*conditionReliability.shrink;
      const abilityScore = base !== null ? base + contextAdj : null;
      const valueScore = h._odds !== null && h._odds > 0 && abilityScore !== null ? Math.log1p(h._odds) : null;
      const finalScore = abilityScore; // 妙味(オッズ)は能力順位から分離

      return {
        ...h, uncertainty:uncertainty(h,{raceDate,scheduledStart,distance,surface,raceClass}), _distVal:distVal, _courseVal:courseVal, _base:base, _coreWeights:core.effective, _bestUndated:core.bestUndated, _coreMissing:core.missing, _factorValues:manualFactors, _abilityScore:abilityScore, _valueScore:valueScore, _recentIndex:recentIndex, _recentMeta:h._recentMeta,
        _recentAdj:recentAdj, _transferAdj:transferAdj, _transferLearn:transferLearn, _paceAdj:paceAdj, _jockeyLearnAdj:jockeyAdj, _jockeySample:learnedJockey.n,
        _styleCourseAdj:styleCourseAdj, _funabashiAdj:funabashiAdj, _funabashiReason:funabashiReason, _formAdj:formAdj, _reliabilityAdj:reliabilityAdj, _oddsBonus:oddsBonus,
        _trainingAdj:trainingAdj*contextScale, _bodyAdj:bodyAdj*contextScale, _layoffAdj:layoffAdj*contextScale, _suitabilityAdj:suitabilityAdj*contextScale, _contextScale:contextScale, _contextShrink:conditionReliability.shrink, _rawContextAdj:rawContextAdj, _contextComponents:{recentAdj,transferAdj,paceAdj,jockeyAdj,styleCourseAdj,trainingAdj,commentAdj,layoffAdj,bodyAdj,formAdj,reliabilityAdj,funabashiAdj,suitabilityAdj}, _paceDistribution:paceForecast, _effectiveLearned:{...effectiveLearned}, _trainingScore:training100, _commentScore:comment100, _commentAdj:commentAdj, _contextAdj:contextAdj, _finalScore:finalScore,
      };
    });
    };
    return { current: calculate(weights), A: calculate({ best:15, avg5:85, dist:0, course:0 }), Balanced: calculate({ best:15, avg5:70, dist:7.5, course:7.5 }), PaceAuto: calculate(weights,{paceType:'AUTO'}), PaceOff: calculate(weights,{noPace:true}) };
  }, [horses, weights, distance, track, surface, raceDate, scheduledStart, decayScale, oddsOn, oddsStrength, paceType, learningOn, learned, jockeyLearning, styleLearning, effectiveLearned, centralTransferLearning, conditionReliability]);

  const computed = modelComputed.current;
  // ---- WIN / PLACE 分離モデル v10.1 ----
  // 保存済み結果の「予測順位→1着率/3着内率」を時系列実績から推定する。
  // 小標本の会場×距離は全体へ縮小し、人気は能力値そのものではなく勝ち切り判定の安全弁にだけ使う。
  const winPlaceCalibration = useMemo(() => {
    const mk=()=>Array.from({length:16},()=>({n:0,win:0,place:0}));
    const global=mk(), exact=mk();
    const completed=learningRaces.filter(r=>learningCompatible(r.predictionLock,predictionBuild)).filter((r:any)=>r.status==='completed' && resultTop3Of(r).length===3);
    const consume=(r:any, arr:any[])=>{
      const ordered=orderedPrediction(r.horses || []);
      ordered.slice(0,15).forEach((h:any,i:number)=>{ const st=arr[i+1]; const f=num(h.finish); st.n++; if(f===1)st.win++; if(f!==null&&f<=3)st.place++; });
    };
    completed.forEach((r:any)=>{ consume(r,global); if(sameTrackDistance(r.track,r.distance,track,distance)) consume(r,exact); });
    const rate=(rank:number,key:'win'|'place')=>{
      const g=global[Math.min(15,Math.max(1,rank))], e=exact[Math.min(15,Math.max(1,rank))];
      const prior=key==='win'?0.10:0.30;
      if(g.n<30)return prior;
      const gr=(g[key]+prior*12)/(g.n+12);
      const er=(e[key]+gr*10)/(e.n+10);
      const strength=e.n<5?0:e.n<10?0.25:e.n<20?0.50:Math.min(0.85,0.65+(e.n-20)*0.01);
      return gr*(1-strength)+er*strength;
    };
    return { rate, global, exact };
  },[learningRaces,track,distance]);

  const modelRanked = useMemo(() => {
    const calculate = (computed: any[]) => {
    // WIN（1着）とPLACE（3着内）を分離。印の◎○はWINを優先し、▲以下はPLACEも使う。
    const rawSorted = computed.filter((h) => h._finalScore !== null).slice().sort((a,b)=>b._finalScore-a._finalScore);
    const rawRank = new Map(rawSorted.map((h,i)=>[h.id,i+1]));
    const rawTop:any=rawSorted[0];
    const fav:any=computed.filter((h:any)=>num(h.ninki)===1&&h._finalScore!==null).sort((a:any,b:any)=>b._finalScore-a._finalScore)[0];
    const favGap=rawTop&&fav?Number(rawTop._finalScore)-Number(fav._finalScore):99;
    const favRawRank=fav ? (rawRank.get(fav.id)||99) : 99;
    // 1人気を4位以下へ落とす場合は再監査。差が小さい時だけ最大+2.4点で救済し、人気だけで◎固定にはしない。
    const marketAnchor=marketOn&&fav&&rawTop&&String(fav.id)!==String(rawTop.id)&&favRawRank>=4&&favGap>=0&&favGap<=6
      ? clamp((6-favGap)/6*2.4,0,2.4) : 0;
    const calibrated = computed.map((h:any)=>{
      const rr = rawRank.get(h.id) || 99;
      const headAdj = h._finalScore === null ? 0 : headRankCalibration.adjust(rr);
      const marketAdj=fav&&String(h.id)===String(fav.id)?marketAnchor:0;
      const winRate=rr<99?winPlaceCalibration.rate(rr,'win'):0;
      const placeRate=rr<99?winPlaceCalibration.rate(rr,'place'):0;
      // 能力点を壊さない範囲で、過去の順位別勝率/複勝率を別スコアとして付与。
      const winAdj=clamp((winRate-0.10)*8,-1.2,1.8);
      const placeAdj=clamp((placeRate-0.30)*4,-0.8,1.2);
      const selection=h._finalScore===null?null:h._finalScore+headAdj+marketAdj+winAdj;
      return { ...h, _rawScore:h._finalScore, _headAdj:headAdj, _marketAnchorAdj:marketAdj, _winRate:winRate, _placeRate:placeRate, _winAdj:winAdj, _placeAdj:placeAdj, _winScore:selection, _placeScore:h._finalScore===null?null:h._finalScore+placeAdj, _selectionScore:selection };
    });

    // ◎○を確定したあと、3番手以下だけヒモ学習で並べ替える。頭候補は絶対にこの処理で変えない。
    const headSorted = calibrated.filter((h:any)=>h._selectionScore!==null).slice().sort((a:any,b:any)=>b._selectionScore-a._selectionScore);
    const headRank = new Map<string, number>(headSorted.map((h:any,i:number)=>[String(h.id), i+1]));
    const withHimo = calibrated.map((h:any) => {
      const rr = headRank.get(String(h.id)) || 99;
      const himoAdj = h._selectionScore === null || rr < 3 ? 0 : himoLearning.adjust(h, rr);
      // 3番手以下はPLACE側を混ぜ、勝ち切り候補と連下候補を同じ物差しにしない。
      const placeBlend = rr < 3 ? 0 : Number(h._placeAdj||0);
      return { ...h, _preHimoRank: rr < 99 ? rr : null, _himoAdj:himoAdj, _himoScore:h._selectionScore===null?null:h._selectionScore+himoAdj+placeBlend };
    });
    const byId = new Map(withHimo.map((h:any)=>[String(h.id), h]));
    const fixedTop2 = headSorted.slice(0,2).map((h:any)=>byId.get(String(h.id))).filter(Boolean);
    const fixedIds = new Set(fixedTop2.map((h:any)=>String(h.id)));
    const tail = withHimo.filter((h:any)=>h._himoScore!==null && !fixedIds.has(String(h.id))).sort((a:any,b:any)=>b._himoScore-a._himoScore);
    const sorted = [...fixedTop2, ...tail];
    const rankMap = new Map<string, number>(sorted.map((h:any,i:number)=>[String(h.id),i]));
    const marks = ["◎", "○", "▲", "△", "△", "☆"];
    const fieldRates=fieldProbabilities(withHimo);
    return withHimo.map((h:any) => {
      const idx = rankMap.get(String(h.id));
      const autoMark = idx !== undefined && idx < marks.length ? marks[idx] : "";
      const reference=fieldRates.get(String(h.id));
      return { ...h, _rankWinRate:h._winRate, _rankPlaceRate:h._placeRate, _winRate:reference?.win??0, _placeRate:reference?.place??0, _probabilityLabel:'未校正のモデル参考率', _unknownAbility:h._base===null&&!nonStarter(h), _finalScore:h._himoScore, _rank: idx !== undefined ? idx + 1 : null, _autoMark: autoMark };
    });
    };
    // ---- 本予想の主計算（v12.9）: 市場確率混合+フォーム混合+近走α0.85+救済+調教/コメント ----
    // 2026-12-07〜12-10 正式157Rの前半/後半検証で両半とも改善した5項目を統合した
    // （mainRanking.ts）。オッズが全出走馬分そろわないレースでは市場混合を無効化し、
    // モデル順位にフォールバックする。補正スタックは比較候補の計算として calculate に残す。
    // 13頭以上では印を8頭まで広げる（従来どおり）。
    const calculateBlend = (computed: any[]) => calculateMainRanking(computed, { track, distance, surface, raceDate });
    const trainingInputs=trainingCandidateInputs(computed,{raceDate,raceNo,track});
    const baseline=calculate(computed);
    const blend=calculateBlend(computed);
    const sonodaInputs=sonodaAuxInputs(computed,{track,raceDate,raceNo,scheduledStart});
    const oi=oiModel(baseline,{track,distance,surface,raceDate,scheduledStart});
    const oiSpecialist=track==='大井'&&[1200,1600].includes(Number(distance));
    const paceCandidatesOn=!oiSpecialist;
    // 本予想はブレンド。大井専用距離だけは従来どおり専用モデルが置き換える。
    // 大井の対象外距離では、専用方式の参考順位（oiEvidence.referenceRank）をブレンド順位へ併記する。
    let current=blend;
    if(oiSpecialist) current=oi||blend;
    else if(oi){ const evById=new Map(oi.map((h:any)=>[String(h.id),h.oiEvidence])); current=blend.map((h:any)=>{ const ev=evById.get(String(h.id)); return ev?{...h,oiModelVersion:OI_MODEL_VERSION,oiEvidence:ev}:h; }); }
    // 会場別専用モデル（型）の併記: 大井以外では、共通テンプレートで計算した会場専用順位
    // （venueEvidence.referenceRank）をブレンド順位へ併記する。本予想の順位・印は変えない。
    // 大井は oiModel の専用モデルが担当するため、ここでは扱わない。
    if(!oiSpecialist&&track!=='大井'){
      const venue=venueModel(baseline,{track,distance,surface,raceDate,scheduledStart});
      if(venue){ const vById=new Map(venue.map((h:any)=>[String(h.id),h.venueEvidence])); current=current.map((h:any)=>{ const ev=vById.get(String(h.id)); return ev?{...h,venueModelVersion:VENUE_MODEL_VERSION,venueEvidence:ev}:h; }); }
    }
    // シャドー候補（2026-12-11事前登録）: 保存時に記録するだけで本予想には影響しない。
    const shadows=shadowRankings(computed,{track,distance,surface,raceDate},current);
    return { ...shadows, OiPeak3:oiSpecialist?oiPeakCandidate(oi||baseline,{track,distance,surface,scheduledStart}):null, PaceAuto:paceCandidatesOn?calculate(modelComputed.PaceAuto):null, PaceOff:paceCandidatesOn?calculate(modelComputed.PaceOff):null, StyleFixed:paceCandidatesOn?calculate(styleFixedInputs(computed)):null, NagoyaHeadRecent:nagoyaHeadRecent(oi||baseline,track), SonodaAux:sonodaInputs?calculate(sonodaInputs):null, OiBaseline:oi&&[1200,1600].includes(Number(distance))?baseline:null, Training:track==='大井'?null:trainingInputs?calculate(trainingInputs):null, current, A: calculate(modelComputed.A), Balanced: calculate(modelComputed.Balanced), Simple85:simple85(computed,{raceDate,scheduledStart,distance,surface,raceClass,track}), Simple85Core:simple85(computed,{raceDate,scheduledStart,distance,surface,raceClass,track},false), UrawaCondition:conditionCandidate(computed,{raceDate,scheduledStart,distance,surface,raceClass,track}), UrawaConditionAux:conditionCandidate(computed,{raceDate,scheduledStart,distance,surface,raceClass,track},true) };
  }, [computed, modelComputed, headRankCalibration, himoLearning, winPlaceCalibration, marketOn,raceDate,raceNo,scheduledStart,distance,surface,raceClass,track]);

  const activeLockedRace = savedRaces.find((r:any)=>r.id===activeSavedRaceId && r.predictionLock);
  const lockDisplayHorses = activeLockedRace && sameField(activeLockedRace,{track,distance,raceNo,horses,raceDate,sourceRaceId}) ? predictionView(activeLockedRace).horses : null;
  // 保存時ロックに印が無いレース（指数なし開催を旧版で保存した帯広等）は、
  // 現在の入力からの再計算を表示する。保存済みロック自体は書き換えない。
  const predictionDisplay = displayPrediction(lockDisplayHorses, modelRanked.current);
  const ranked = predictionDisplay.horses;
  const displayedLock = predictionDisplay.fromLock ? activeLockedRace.predictionLock : null;

  // 市場併用（Combined）確率の参照表示用。保存済みレースは固定時点の確率を使い、
  // 未保存なら現在の入力からその場で計算する。表示専用で、予想（印・順位）は変更しない。
  const combinedProbabilities = useMemo(() => {
    if (displayedLock) return displayedLock.probabilities || null;
    return probabilityCandidates(ranked, { sourceName, scheduledStart }, new Date().toISOString());
  }, [displayedLock, ranked, sourceName, scheduledStart]);

  // 勝負レース表示（表示のみ・印不変）。保存済みは保存時の記録／材料で判定し、
  // 未保存は現在の入力とごま軸で判定する。軸が無い・オッズ未完備では出さない。
  const shobuAssessment = useMemo(() => {
    if (displayedLock) return shobuFromLock(displayedLock);
    const head = ranked.find((h:any)=>finite(h._rank)===1 && !nonStarter(h));
    return assessShobu(combinedProbabilities, head?.umaban, gomaAxis);
  }, [displayedLock, ranked, combinedProbabilities, gomaAxis]);

  // ---- 新旧モデル並行検証（実験版 / 保存データは読み取り専用） ----
  // 現存保存値による近似比較。事前固定A/B比較とは別集計。
  // 過去の結果を特徴量へ入れず、欠損項目は補正ゼロ。過去データを再学習・上書きしない。
  const flowPrediction = useMemo(() => {
    const runners:any[] = ranked.filter((h:any) => h.umaban);
    const n = runners.length;
    if (n < 2) return { stages: [], paceLabel: paceType || "M", paceScore: 50, summary: "", beneficiaries: [], risks: [], focus: null, evidence: 0, escapeCount: 0, forwardCount: 0, frontCount: 0, escapeStyleCount: 0, leaders: [] };
    const maxU = Math.max(...runners.map((h:any)=>Number(h.umaban)||1), n);
    const stylePos:any = { "逃":0.10, "先":0.27, "自在":0.42, "差":0.57, "追":0.76 };
    const styleLane:any = { "逃":0.30, "先":0.42, "自在":0.50, "差":0.60, "追":0.68 };

    const observed = (h:any, phase:"start"|"mid"|"turn") => {
      const runs = Array.isArray(h.recentPositions) ? h.recentPositions : [];
      let sw=0, sv=0, used=0;
      runs.slice(0,5).forEach((r:any, i:number) => {
        const ps = Array.isArray(r.positions) ? r.positions : [];
        const nums = ps.map((x:any)=>Number(x)).filter((x:number)=>Number.isFinite(x) && x>0);
        if (!nums.length) return;
        let pos:number|null = null;
        if (phase === "start") {
          const early = ps.slice(0, Math.min(2, ps.length)).map((x:any)=>Number(x)).filter((x:number)=>Number.isFinite(x)&&x>0);
          pos = early.length ? early[0] : nums[0];
        } else if (phase === "mid") {
          const midIdx = Math.max(0, Math.min(ps.length-1, Math.floor((ps.length-1)*0.55)));
          const cand = Number(ps[midIdx]);
          pos = Number.isFinite(cand) && cand>0 ? cand : nums[Math.min(nums.length-1, Math.floor(nums.length/2))];
        } else {
          const rev = [...ps].reverse().map((x:any)=>Number(x)).filter((x:number)=>Number.isFinite(x)&&x>0);
          pos = rev.length ? rev[0] : nums[nums.length-1];
        }
        const fs = Number(r.fieldSize) || Math.max(pos || 1, n);
        const pct = fs>1 && pos ? clamp((pos-1)/(fs-1),0,1) : 0.5;
        const sameTrack = sameTrackName(r.track, track);
        const sameDist = sameDistanceValue(r.distance, distance);
        const conditionW = sameTrack && sameDist ? 1.70 : sameTrack ? 1.32 : sameDist ? 1.14 : 0.90;
        const recencyW = 1 / (1 + i*0.22);
        const w = conditionW * recencyW;
        sv += pct*w; sw += w; used += 1;
      });
      return { pct: sw ? sv/sw : null, used };
    };

    const movementHistory = (h:any) => {
      const runs = Array.isArray(h.recentPositions) ? h.recentPositions : [];
      let sum=0, sw=0, used=0;
      runs.slice(0,5).forEach((r:any,i:number)=>{
        const ps=(Array.isArray(r.positions)?r.positions:[]).map((x:any)=>Number(x));
        const valid=ps.filter((x:number)=>Number.isFinite(x)&&x>0);
        if (valid.length<2) return;
        const first=valid[0], last=valid[valid.length-1];
        const fs=Number(r.fieldSize)||Math.max(first,last,n);
        if (fs<=1) return;
        // +なら道中～4角で前進している
        const gain=(first-last)/(fs-1);
        const sameTrack=sameTrackName(r.track, track);
        const sameDist=sameDistanceValue(r.distance, distance);
        const w=(sameTrack&&sameDist?1.65:sameTrack?1.28:sameDist?1.10:0.90)/(1+i*0.20);
        sum+=gain*w; sw+=w; used+=1;
      });
      return { value:sw?clamp(sum/sw,-0.45,0.45):0, used };
    };

    const paceConditionIndex = (h:any, targetPace:string) => {
      const runs = Array.isArray(h.recentRuns) ? h.recentRuns : [];
      let sv=0, sw=0, used=0;
      runs.slice(0,6).forEach((r:any,i:number)=>{
        const idx=finite(r.index);
        if (idx===null) return;
        const samePace=String(r.pace||"")===targetPace;
        const sameTrack=sameTrackName(r.track, track);
        const sameDist=sameDistanceValue(r.distance, distance);
        const w=(samePace?1.55:0.72)*(sameTrack&&sameDist?1.45:sameTrack?1.20:sameDist?1.08:0.92)/(1+i*0.18);
        sv+=idx*w; sw+=w; used+=samePace?1:0;
      });
      return { value:sw?sv/sw:null, used };
    };

    const zFrom = (h:any, key:string) => {
      const vals = runners.map((x:any)=>Number(x[key])).filter((x:number)=>Number.isFinite(x));
      const v = Number(h[key]);
      if (!Number.isFinite(v) || vals.length<3) return 0;
      const mean = vals.reduce((a:number,b:number)=>a+b,0)/vals.length;
      const sd = Math.sqrt(vals.reduce((a:number,b:number)=>a+(b-mean)*(b-mean),0)/vals.length) || 1;
      return clamp((v-mean)/sd,-2,2);
    };

    const baseRows = runners.map((h:any) => {
      const st = observed(h,"start"), md = observed(h,"mid"), tn = observed(h,"turn");
      const mv = movementHistory(h);
      const style = stylePos[h.runningStyle] ?? 0.46;
      const horseNo = Number(h.umaban)||Math.ceil(n/2);
      const gate = clamp((horseNo-1)/Math.max(1,maxU-1),0,1);
      const singles = n <= 8 ? n : Math.max(0,16-n);
      const flowWaku = n <= 8 ? clamp(horseNo,1,8) : (horseNo <= singles ? horseNo : singles + Math.ceil((horseNo-singles)/2));

      // 高いスタート/追走指数は前へ行けるとみなし、近走通過順を主に初期位置を作る。
      const startAbility = clamp(0.5 - zFrom(h,"_start")*0.10 - zFrom(h,"_oikake")*0.07,0.05,0.95);
      const obsW = st.pct===null ? 0 : clamp(0.30 + st.used*0.055,0.30,0.58);
      let startPct = style*(0.44-obsW*0.16) + (st.pct ?? style)*obsW + gate*0.075 + startAbility*0.105;
      if (["逃","先"].includes(h.runningStyle||"") && gate<0.35) startPct -= 0.035;
      if (h.runningStyle==="追" && gate>0.60) startPct += 0.025;
      startPct = clamp(startPct,0.02,0.95);

      const baseLane = clamp(0.14 + gate*0.72,0.12,0.88);
      const startLane = baseLane;
      return { ...h, _flowSt:st, _flowMd:md, _flowTn:tn, _flowMv:mv, _flowStyle:style, _flowGate:gate,
        flowWaku:clamp(Math.round(flowWaku),1,8), startPct, startLane };
    });

    // スタート予測から隊列圧を計算し、入力されたS/M/Hと合成する。
    const escapeCount = baseRows.filter((h:any)=>h.runningStyle==="逃" || h.startPct<0.17).length;
    const forwardCount = baseRows.filter((h:any)=>h.startPct<0.34).length;
    // ペース較正2026-12-23（formal154R・実通過順）: 現行pressureは前半ラップと無相関(ρ-0.04)で
    // AUTO全M化していた。脚質構成 frontCount が相関(ρ+0.33)。分布S18%/M63%/H19%。
    // Hで差追圏は下がる(26→24→19%)ため、ペース補正は現行の1/4に縮小。
    const frontCount = baseRows.filter((h:any)=>["逃","先"].includes(h.runningStyle||"")).length;
    const escapeStyleCount = baseRows.filter((h:any)=>h.runningStyle==="逃").length;
    const paceScore = resolvePaceScore(paceType, frontCount, escapeStyleCount);
    const inferredPace = paceLabelFromScore(paceScore);

    const scoreSorted = baseRows.filter((h:any)=>h._finalScore!==null).slice().sort((a:any,b:any)=>Number(b._finalScore)-Number(a._finalScore));
    const scoreRank = new Map(scoreSorted.map((h:any,i:number)=>[String(h.id),i]));

    const raw = baseRows.map((h:any) => {
      const styleLearn = clamp(Number(h._styleCourseAdj||0)/1.6,-1,1);
      const jockey = clamp(Number(h._jockeyLearnAdj||0)/3.8,-1,1);
      const paceHist = paceConditionIndex(h,inferredPace);
      const recentZ = zFrom(h,"_recentIndex");
      const finishZ = zFrom(h,"_agari");
      const totalZ = zFrom(h,"_finalScore");
      const movement = Number(h._flowMv?.value||0);
      const style = h._flowStyle;

      // 向正面：初期位置を引き継ぎつつ、Hなら差し追込が徐々に詰め、逃先は少し消耗。
      let midPct = (h._flowMd.pct ?? h.startPct)*0.42 + h.startPct*0.36 + style*0.12 + (0.5-styleLearn*0.10-jockey*0.045)*0.10;
      if (inferredPace==="H") {
        if (h.runningStyle==="逃") midPct += 0.014;
        else if (h.runningStyle==="先") midPct += 0.006;
        else if (h.runningStyle==="差") midPct -= 0.008;
        else if (h.runningStyle==="追") midPct -= 0.011;
      } else if (inferredPace==="S") {
        if (h.runningStyle==="逃") midPct -= 0.010;
        else if (h.runningStyle==="先") midPct -= 0.006;
        else if (h.runningStyle==="差") midPct += 0.005;
        else if (h.runningStyle==="追") midPct += 0.013;
      }
      midPct -= movement*0.08;
      midPct = clamp(midPct,0.02,0.97);

      // 最終コーナー：過去の「前半→4角」の進出力を明示的に使い、ペース消耗を強める。
      const rank = scoreRank.get(String(h.id));
      const abilityPct = rank===undefined ? 0.58 : clamp(rank/Math.max(1,n-1),0,1);
      const paceFit = clamp(Number(h._paceAdj||0)/2.5,-1,1);
      const context = clamp(Number(h._contextAdj||0)/10,-1,1);
      const form = clamp((Number(h._formAdj||0)+Number(h._recentAdj||0))/3,-1,1);
      let turnPct = (h._flowTn.pct ?? midPct)*0.34 + midPct*0.28 + abilityPct*0.15 + (0.5-paceFit*0.13-context*0.06-form*0.06)*0.11 + (0.5-movement)*0.12;
      if (inferredPace==="H") {
        if (h.runningStyle==="逃") turnPct += 0.026;
        else if (h.runningStyle==="先") turnPct += 0.014;
        else if (h.runningStyle==="差") turnPct -= 0.018;
        else if (h.runningStyle==="追") turnPct -= 0.026;
      } else if (inferredPace==="S") {
        if (h.runningStyle==="逃") turnPct -= 0.019;
        else if (h.runningStyle==="先") turnPct -= 0.011;
        else if (h.runningStyle==="差") turnPct += 0.013;
        else if (h.runningStyle==="追") turnPct += 0.024;
      }
      turnPct -= movement*0.16;
      turnPct -= paceFit*0.035;
      turnPct = clamp(turnPct,0.02,0.98);

      // ゴール前：4角位置 + 末脚/近5走/総合力 + ペース恩恵。
      // 「追込だから上げる」ではなく、過去の位置上昇と指数の裏付けがある馬だけ大きく動かす。
      let closePower = recentZ*0.032 + finishZ*0.030 + totalZ*0.038 + movement*0.18 + paceFit*0.035;
      if (inferredPace==="H") {
        if (h.runningStyle==="追") closePower += 0.019;
        else if (h.runningStyle==="差") closePower += 0.014;
        else if (h.runningStyle==="逃") closePower -= 0.021;
        else if (h.runningStyle==="先") closePower -= 0.010;
      } else if (inferredPace==="S") {
        if (h.runningStyle==="逃") closePower += 0.015;
        else if (h.runningStyle==="先") closePower += 0.009;
        else if (h.runningStyle==="差") closePower -= 0.010;
        else if (h.runningStyle==="追") closePower -= 0.020;
      }
      // 同じペースで指数実績がある場合だけ小幅に確信を足す。
      if (paceHist.value!==null && paceHist.used>0) closePower += clamp((Number(paceHist.value)-Number(h._recentIndex||paceHist.value))/60,-0.025,0.025);
      let goalPct = clamp(turnPct - closePower,0.01,0.99);

      const midLane = clamp(h.startLane*0.62 + (styleLane[h.runningStyle]??0.50)*0.38,0.10,0.90);
      let turnLane = midLane + (["差","追"].includes(h.runningStyle||"")?0.07:0) - (h.runningStyle==="逃"?0.04:0);
      turnLane = clamp(turnLane,0.10,0.92);
      const goalLane = clamp(turnLane + (h.runningStyle==="追"?0.025:0),0.10,0.94);

      const evidence = h._flowSt.used + h._flowMd.used + h._flowTn.used + Number(h._recentMeta?.sameCount||0) + Number(h._flowMv.used||0);
      const styleConfidence = clamp(Number(h.styleConfidence||0)/100,0,1);
      const baseConf = 44 + Math.min(25,evidence*2.7) + styleConfidence*16 + (h._finalScore!==null?7:0) - (h._recentMeta?.isJraTransfer?7:0);
      const conf = Math.round(clamp(baseConf,35,94));
      const reasons:string[] = [];
      if (h._flowSt.used || h._flowMd.used || h._flowTn.used) reasons.push(`近走通過順${Math.max(h._flowSt.used,h._flowMd.used,h._flowTn.used)}走`);
      if (h.runningStyle) reasons.push(`脚質:${h.runningStyle}`);
      if (Math.abs(movement)>=0.04) reasons.push(`後半${movement>0?"進出":"後退"}実績`);
      if (Number(h._recentMeta?.sameCount||0)>0) reasons.push(`同場同距離${h._recentMeta.sameCount}本`);
      if (paceHist.used>0) reasons.push(`${inferredPace}ペース実績${paceHist.used}走`);
      if (Math.abs(Number(h._jockeyLearnAdj||0))>=0.35) reasons.push(`騎手傾向${h._jockeyLearnAdj>0?"＋":"−"}`);
      if (h._recentMeta?.isJraTransfer) reasons.push(`中央転入${h._recentMeta.transferStage||""}戦目`);
      if (h._trainingScore!==null || h._commentScore!==null) reasons.push("調教/コメント反映");

      const deltaTurn = midPct-turnPct;
      const deltaGoal = turnPct-goalPct;
      const movementText = deltaGoal>0.07?"直線で大幅浮上":deltaGoal>0.035?"直線で浮上":deltaGoal<-0.07?"直線で失速":deltaGoal<-0.035?"直線で後退":deltaTurn>0.05?"4角で進出":deltaTurn<-0.05?"4角で後退":"位置維持";
      return { ...h, midPct, turnPct, goalPct, midLane, turnLane, goalLane, flowConfidence:conf, flowReasons:reasons, flowMovementText:movementText };
    });

    const toStage = (keyPct:string,keyLane:string,label:string,direction:"left"|"right", confDrop=0) => {
      const placed = raw.map((h:any) => {
        const pct = Number(h[keyPct]);
        const lane = Number(h[keyLane]);
        const x = direction === "left" ? 10 + pct*80 : 90 - pct*80;
        let y = 18 + lane*68;
        return { ...h, flowX:x, flowY:y };
      }).sort((a:any,b:any)=>a.flowX-b.flowX);
      const settled:any[] = [];
      placed.forEach((h:any)=>{
        let y = h.flowY;
        for (let tries=0; tries<7; tries++) {
          const collision = settled.some((p:any)=>Math.abs(p.flowX-h.flowX)<7.2 && Math.abs(p.flowY-y)<12.5);
          if (!collision) break;
          y = clamp(y + (tries%2===0 ? 12 : -18),11,91);
        }
        settled.push({...h,flowY:y});
      });
      const avgConf = Math.round(clamp(settled.reduce((a:number,h:any)=>a+h.flowConfidence,0)/Math.max(1,settled.length)-confDrop,30,95));
      return { key:keyPct, label, direction, horses:settled, confidence:avgConf };
    };

    const stages = [
      toStage("startPct","startLane","スタート後","left",0),
      toStage("midPct","midLane","向正面","right",4),
      toStage("turnPct","turnLane","最終コーナー","left",9),
      toStage("goalPct","goalLane","ゴール前","left",13),
    ];

    const goalSorted = raw.slice().sort((a:any,b:any)=>a.goalPct-b.goalPct);
    const leaders = raw.slice().sort((a:any,b:any)=>a.turnPct-b.turnPct).slice(0,Math.min(3,raw.length));
    // 較正2026-12-23: Hで差追圏は下がるため展開利候補から外す。内枠1-2×差追は圏19.0%・A/E0.65で不利懸念へ。
    const benPool = inferredPace==="H" ? raw.filter((h:any)=>!["差","追"].includes(h.runningStyle||"")) : raw;
    const beneficiaries = benPool.slice().sort((a:any,b:any)=>(b.turnPct-b.goalPct)-(a.turnPct-a.goalPct)).slice(0,3);
    const innerRear = raw.filter((h:any)=>(h.flowWaku??9)<=2 && ["差","追"].includes(h.runningStyle||""));
    const riskBase = raw.slice().sort((a:any,b:any)=>(b.goalPct-b.startPct)-(a.goalPct-a.startPct));
    const risks = [...innerRear, ...riskBase.filter((h:any)=>!innerRear.includes(h))].slice(0,3);
    const leadText = leaders.length ? leaders.map((h:any)=>`${h.umaban}${isUsableHorseName(h.name)?h.name:""}`).join("・") : "未判定";
    const goalText = goalSorted.slice(0,3).map((h:any)=>`${h.umaban}${isUsableHorseName(h.name)?h.name:""}`).join("・");
    const paceExplain = inferredPace==="H" ? "前方勢が厚く前半は速くなりやすい構成。過去154RではHで差追の馬券内率はむしろ下がった" : inferredPace==="S" ? "前方勢が薄い構成。過去154Rでは差追が届きやすく、序盤先頭は残りにくかった" : "前方勢は標準的な構成";
    const summary = `${inferredPace}寄り。4角先頭圏は ${leadText}。ゴール前の浮上候補は ${goalText}。${paceExplain}。`;
    const focus = flowFocusId ? raw.find((h:any)=>String(h.id)===String(flowFocusId)) || null : null;
    const evidence = raw.reduce((a:number,h:any)=>a+(h.flowReasons?.length||0),0);
    return { stages, paceLabel:inferredPace, paceScore, summary, beneficiaries, risks, focus, evidence, escapeCount, forwardCount, frontCount, escapeStyleCount, leaders };
  }, [ranked, track, distance, paceType, flowFocusId]);

  const raceAnalytics = useMemo(() => {
    const scored = ranked.filter((h) => h._finalScore !== null).sort((a,b)=>b._finalScore-a._finalScore);
    if (!scored.length) return { chaos: 0, label: "未判定", reasons: [], marked: [], bets: [] };
    // 波乱度v2（2026-12-23較正）: formal154Rで検証。旧式は「堅い」が一度も出ず
    // 分布が35〜87に圧縮されていた。新式は朝1人気オッズ（市場の割れ）を主入力に、
    // モデル上位5の団子度と1人気のモデル順位を加える。表示のみ・印不変。
    // 較正実績: 堅い25R=1人気圏外12%・勝ち馬平均人気2.2 / やや堅い49R=29%・3.0 /
    // 中波乱44R=55%・4.2 / 波乱33R=45%・4.6（圏内人気和は単調増加）。
    const modelScored = ranked.filter((h:any)=>h._modelScore!==null&&h._modelScore!==undefined)
      .slice().sort((a:any,b:any)=>b._modelScore-a._modelScore);
    const oddsList = ranked.map((h:any)=>num(h.odds)).filter((v:any)=>v!==null&&v>0).sort((a:number,b:number)=>a-b);
    let chaos = 15;
    const reasons: string[] = [];
    if (oddsList.length >= 3) {
      const favOdds = oddsList[0];
      if (favOdds >= 4) { chaos += 35; reasons.push(`1番人気が${favOdds}倍と市場が割れている`); }
      else if (favOdds >= 3) { chaos += 25; reasons.push(`1番人気${favOdds}倍で信頼度は中程度`); }
      else if (favOdds >= 2.2) { chaos += 15; reasons.push(`1番人気${favOdds}倍`); }
      else if (favOdds >= 1.7) { chaos += 5; reasons.push(`1番人気${favOdds}倍で堅め`); }
      else reasons.push(`1番人気${favOdds}倍の圧倒的人気`);
    } else {
      chaos += 20; reasons.push("オッズ未取得のため暫定判定");
    }
    if (modelScored.length >= 5) {
      const gap15 = modelScored[0]._modelScore - modelScored[4]._modelScore;
      if (gap15 < 7) { chaos += 15; reasons.push("モデル上位5頭が団子状態"); }
      else if (gap15 < 12) { chaos += 8; reasons.push("モデル上位の差が小さい"); }
    }
    const favorite = modelScored.find((h:any)=>num(h.ninki)===1);
    if (!favorite || modelScored.indexOf(favorite) >= 3) { chaos += 15; reasons.push("1番人気のモデル評価が低め"); }
    else if (modelScored.indexOf(favorite) >= 1) { chaos += 7; reasons.push("1番人気とモデル1位が不一致"); }
    const valueHorses = scored.filter((h)=>num(h.ninki)!==null && num(h.ninki)>=6 && h._rank<=6);
    if (valueHorses.length >= 2) reasons.push("人気薄の高評価馬（穴候補）が複数");
    else if (valueHorses.length === 1) reasons.push("人気薄の高評価馬（穴候補）あり");
    chaos = Math.round(clamp(chaos, 5, 95));
    const label = chaos >= 55 ? "波乱" : chaos >= 40 ? "中波乱" : chaos >= 25 ? "やや堅い" : "堅い";
    const enhanced = ranked.map((h) => {
      const popularity = num(h.ninki);
      const valueGap = popularity !== null && h._rank !== null ? popularity - h._rank : 0;
      const odds = num(h.odds);
      const valueScore = Math.round(clamp(50 + valueGap * 7 + (odds && odds >= 10 ? 5 : 0), 20, 95));
      return { ...h, _valueScore: valueScore };
    });
    const marked = enhanced.filter((h)=>h.mark || h._autoMark).map((h)=>({ ...h, _displayMark: h.mark || h._autoMark }))
      .sort((a,b)=>(MARK_ORDER[a._displayMark]??9)-(MARK_ORDER[b._displayMark]??9));
    const pick = (m) => marked.find((h)=>h._displayMark===m);
    const main = pick("◎"), sub = pick("○"), thirdPick = pick("▲");
    const deltas = marked.filter((h)=>["△","☆"].includes(h._displayMark)).slice(0,3);
    const bets: string[] = [];
    if (main) bets.push(`単勝 ${main.umaban}`);
    if (main && sub) bets.push(`馬連 ${main.umaban}-${sub.umaban}`);
    if (main) deltas.slice(0,2).forEach((h)=>bets.push(`ワイド ${main.umaban}-${h.umaban}`));
    if (main && sub && thirdPick) bets.push(`三連複 ${main.umaban}-${sub.umaban}-${thirdPick.umaban}`);
    return { chaos, label, reasons, marked, bets };
  }, [ranked, paceType]);

  const parseResultOrder = (raw: string) => {
    const nums = String(raw || "").match(/\d{1,2}/g)?.map(Number) || [];
    if (nums.length !== 3) return { ok: false as const, message: "1着-2着-3着の馬番を3頭入力してください（例: 3-11-5）", order: [] as number[] };
    if (new Set(nums).size !== 3) return { ok: false as const, message: "同じ馬番は重複して入力できません", order: nums };
    const resultField = savedRaces.find((r:any)=>r.id===activeSavedRaceId)?.horses || ranked;
    const valid = new Set(resultField.map((h:any)=>Number(h.umaban)).filter(Number.isFinite));
    const invalid = nums.filter(n=>!valid.has(n));
    if (invalid.length) return { ok: false as const, message: `存在しない馬番があります: ${invalid.join(", ")}`, order: nums };
    return { ok: true as const, message: "", order: nums };
  };

  function factorGetters(pace:string=paceType) { return {
    training:(h:any)=>observed(h,'trainingScore')===null?null:Number(observed(h,'trainingScore'))-70,
    comment:(h:any)=>String(h.comment||'').trim()?scoreCommentText(h.comment)-55:null,
    pace:(h:any)=>pace==='AUTO'?finite(h._paceAdj):STYLE_PACE_SCORE[pace]?.[h.runningStyle]??null,
    ground:(h:any)=>observed(h,'groundFit')===null?null:Number(observed(h,'groundFit'))-50,
    classFit:(h:any)=>observed(h,'classFit')===null?null:Number(observed(h,'classFit'))-50,
    jockey:(h:any)=>observed(h,'jockeyIndex')===null?null:Number(observed(h,'jockeyIndex'))-50,
    gate:(h:any)=>observed(h,'gateFit')===null?null:Number(observed(h,'gateFit'))-50,
    body:(_h:any)=>null,
    pedigree:(h:any)=>observed(h,'pedigreeFit')===null?null:Number(observed(h,'pedigreeFit'))-50,
    condition:(h:any)=>observed(h,'condition')===null?null:Number(observed(h,'condition'))-50,
  }; }

  function learningDelta(topValues:number[], otherValues:number[]) {
    if (!topValues.length || !otherValues.length) return 0;
    const mean=(xs:number[])=>xs.reduce((a,b)=>a+b,0)/xs.length;
    const a=mean(topValues), b=mean(otherValues);
    const all=[...topValues,...otherValues];
    const mu=mean(all);
    const variance=all.reduce((sum,v)=>sum+(v-mu)*(v-mu),0)/Math.max(1,all.length-1);
    const sd=Math.sqrt(variance);
    const effect=Math.abs(a-b)/Math.max(sd, 4);
    if (effect < 0.18) return 0;
    const magnitude=clamp(0.01 + effect*0.012, 0.01, 0.04);
    return a>b ? magnitude : -magnitude;
  };

  function learnFromRace(raceHorses:any[], pace:string, base:any) {
    const top3 = raceHorses.filter((h:any)=>{ const f=num(h.finish); return f!==null && f>=1 && f<=3; });
    const topIds = new Set(top3.map((h:any)=>String(h.id || h.umaban)));
    const others = raceHorses.filter((h:any)=>!topIds.has(String(h.id || h.umaban)));
    if (top3.length < 3 || !others.length) return { next: base, changes: {} as Record<string,number> };
    const getters:any = factorGetters(pace);
    const next={...base};
    const changes:Record<string,number>={};
    Object.entries(getters).forEach(([key,getter]:any)=>{
      const topValues=top3.map((h:any)=>getter(h)).filter((v:any)=>typeof v==='number'&&Number.isFinite(v));
      const otherValues=others.map((h:any)=>getter(h)).filter((v:any)=>typeof v==='number'&&Number.isFinite(v));
      const delta=learningDelta(topValues,otherValues);
      if (!delta) return;
      const before=Number(base[key] ?? 1);
      const after=clamp(before+delta,0.65,1.35);
      next[key]=Number(after.toFixed(4));
      changes[key]=Number((after-before).toFixed(4));
    });
    return {next,changes};
  };

  const learningSummary = useMemo(() => {
    if (!analysisOpen) return {total:0,topWin:0,topPlace:0,markedTop3:0,totalTop3:0};
    const completed = validHistory.filter((r)=>r.status === "completed");
    let topWin=0, topPlace=0, markedTop3=0, totalTop3=0, total=0;
    completed.forEach((r)=>{
      const all=(r.horses||[]);
      const actual=resultTop3Of(r);
      if(actual.length<3) return;
      total += 1;
      totalTop3 += 3;
      const pred=orderedPrediction(all);
      const top=pred[0];
      const winner=actual.find((h:any)=>num(h.finish)===1);
      const actualIds=new Set(actual.map((h:any)=>String(h.id||h.umaban)));
      if(top && winner && String(top.id||top.umaban)===String(winner.id||winner.umaban)) topWin += 1;
      if(top && actualIds.has(String(top.id||top.umaban))) topPlace += 1;
      markedTop3 += actual.filter((h:any)=>["◎","○","▲","△","☆"].includes(h.mark||h._autoMark||"")).length;
    });
    return { total, topWin, topPlace, markedTop3, totalTop3 };
  }, [validHistory,analysisOpen]);

  const dataQuality = useMemo(()=>fieldAudit(ranked),[ranked]);
  const confidence = useMemo(()=>{
    const unknown=ranked.filter(h=>!nonStarter(h)&&num(h._base)===null).length;
    const rows=validHistory.filter(r=>learningCompatible(r.predictionLock,predictionBuild)&&verifiedBeforeStart(r)&&r.track===track&&(r.horses.length>=12)===(horses.length>=12));
    const st=outcomeStats(rows);
    return {score:dataQuality.score,grade:unknown?'要確認':st.n<30?'検証中':'参考',reasons:[`同版・発走前確認 ${st.n}件`,`未知馬 ${unknown}頭`,'入力充足点であり的中確率ではありません'],win:st.win,place:st.place,top5:st.top5,n:st.n};
  },[ranked,dataQuality,validHistory,track,horses.length]);

  const buildReview = (race:any) => {
    const all=(race?.horses||[]);
    const actual=resultTop3Of(race);
    if(actual.length<3) return null;
    const pred=orderedPrediction(all);
    const top=pred[0], top3=actual;
    const missed=top3.filter((h:any)=>!["◎","○","▲","△","☆"].includes(h.mark||""));
    const actualIds=new Set(top3.map((h:any)=>String(h.id||h.umaban)));
    const over=pred.filter((h:any)=>["◎","○","▲"].includes(h.mark||"") && !actualIds.has(String(h.id||h.umaban)));
    const notes:string[]=[];
    missed.forEach((h:any)=>{
      const ts=num(h.trainingScore)??GRADE_TO_TRAINING_100[h.training]??70;
      if(ts>=80) notes.push(`${h.umaban} ${h.name}: 調教高評価(${ts})を印に反映できず`);
      else if(num(h.avg5)!==null && num(h.avg5)>=80) notes.push(`${h.umaban} ${h.name}: 近走指数${h.avg5}を評価不足`);
      else notes.push(`${h.umaban} ${h.name}: 好走馬を無印。条件適性・展開・人気乖離を再検証候補`);
    });
    over.slice(0,2).forEach((h:any)=>notes.push(`${h.umaban} ${h.name}: ${h.mark}評価だったが3着外。高評価要因を過大評価した可能性`));
    if(!notes.length) notes.push("上位評価と実着順のズレは小さめでした");
    const hitTop3=top3.filter((h:any)=>["◎","○","▲","△","☆"].includes(h.mark||"")).length;
    const winner=top3.find((h:any)=>num(h.finish)===1);
    const topWon=top&&winner&&String(top.id||top.umaban)===String(winner.id||winner.umaban);
    const grade = topWon ? "A" : hitTop3===3 ? "B" : hitTop3>=2 ? "C" : hitTop3===1 ? "D" : "E";
    const ref=(h:any)=>h?{id:h.id,umaban:h.umaban,name:h.name,finish:h.finish,mark:h.mark||h._autoMark,_rank:h._rank}:null;
    return { grade, actual:top3.map(ref), top:ref(top), missed:missed.map(ref), notes };
  };

  const conditionStats = useMemo(()=>{
    if (!analysisOpen || analysisTab!=="conditions") return [];
    const map=new Map<string,any>();
    validHistory.filter(r=>r.status==='completed').forEach(r=>{
      const key=`${r.track} ${r.distance||''}m`;
      const actual=resultTop3Of(r);
      if(actual.length<3)return;
      const pred=orderedPrediction(r.horses || []);
      const st=map.get(key)||{key,races:0,wins:0,places:0}; st.races++;
      const winner=actual.find((h:any)=>num(h.finish)===1);
      const actualIds=new Set(actual.map((h:any)=>String(h.id||h.umaban)));
      if(pred[0]&&winner&&String(pred[0].id||pred[0].umaban)===String(winner.id||winner.umaban))st.wins++;
      if(pred[0]&&actualIds.has(String(pred[0].id||pred[0].umaban)))st.places++;
      map.set(key,st);
    });
    return [...map.values()].sort((a,b)=>b.races-a.races);
  },[validHistory,analysisOpen,analysisTab]);

  const backtest = useMemo(()=>{
    if (!analysisOpen || analysisTab!=="backtest") return {races:0,win:0,place:0,top3Capture:0};
    const completed=validHistory.filter(r=>r.status==='completed');
    let races=0, win=0, place=0, top3Capture=0;
    completed.forEach(r=>{
      const actual=resultTop3Of(r);
      if(actual.length<3)return;
      const pred=orderedPrediction(r.horses || []);
      if(!pred.length){races++;return;} races++;
      const winner=actual.find((h:any)=>num(h.finish)===1);
      const actualIds=new Set(actual.map((h:any)=>String(h.id||h.umaban)));
      if(winner&&String(pred[0].id||pred[0].umaban)===String(winner.id||winner.umaban))win++;
      if(actualIds.has(String(pred[0].id||pred[0].umaban)))place++;
      top3Capture += actual.filter((h:any)=>['◎','○','▲','△','☆'].includes(h.mark||'')).length;
    });
    return {races,win,place,top3Capture};
  },[validHistory,analysisOpen,analysisTab]);

  const currentRaceSnapshot = (id: string = crypto.randomUUID(), previous: any = {}): any => ({
    ...previous,
    id,
    title: `${track}${raceNo}R ${distance || ""}m`.trim(),
    raceName,
    raceDate, scheduledStart, sourceName, sourceRaceId, gomaAxis, revisionOf, marketOn, modelVersion:MODEL_VERSION,
    raceNo,
    track,
    surface,
    distance,
    going,
    raceClass,
    paceType,
    learningOn,
    weights,
    agariBonus,
    oddsOn,
    decayScale,
    oddsStrength,
    confidenceSnapshot: confidence,
    dataQualitySnapshot: dataQuality,
    horses: ranked.map((h) => ({ ...h, mark: h.mark || h._autoMark || "", predictedScore: h._finalScore })),
    status: previous.status || "pending",
    savedAt: previous.savedAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });

  const saveRaceForLater = async (options:any = {}) => {
    if (automaticSave.current) await automaticSave.current;
    if (!storageReady) { flash(archiveState==='loading'?'保存レースを読み込み中です。少し待ってから保存してください':'保存データの読込に失敗しています。今の入力を「全データ保存」で保全してください'); return; }
    if (committing.current) { flash('別の保存処理中です。完了後に再試行してください'); return; }
    if (!horses.length || !horses.some(h=>!nonStarter(h))) { flash('出走予定馬を入力してください'); return; }
    committing.current = true;
    try {
      const updateDraft=options?.updateDraft;
      const updatePlan=updateDraft?planDraftUpdate(live.current.savedRaces,updateDraft):null;
      if(updatePlan&&!updatePlan.canUpdate)throw new Error(updatePlan.reason);
      const replacing=updatePlan?.record;
      const existing = replacing || live.current.savedRaces.find((r:any)=>r.id===activeSavedRaceId);
      if (!replacing && (existing?.status === 'completed' || existing?.predictionLock)) throw new Error('固定済み予測は更新できません。結果は「結果入力」から保存してください。再予測は新規保存になります');
      if(!raceDate)throw new Error('開催日を入力してください');
      if(startTime&&!scheduledStart)throw new Error('発走時刻が不正です');
      const duplicate=live.current.savedRaces.find(r=>eventKey(r)===eventKey({raceDate,track,raceNo,sourceName,sourceRaceId}));
      if(duplicate&&duplicate.id!==revisionOf&&duplicate.id!==replacing?.id)throw new Error('同じレースが保存済みです。保存履歴から読み込み、再予測を選んでください');
      const id = existing?.id || crypto.randomUUID();
      const snapshot = currentRaceSnapshot(id, existing || {});
      if (existing && !replacing && !sameField(existing,snapshot)) throw new Error('別の出走馬です。新しい出馬表として取り込んで保存してください');
      // Keep the scored inputs unchanged. Sanitization belongs before scoring, never after it.
      snapshot.horses = clone(ranked.map((h:any)=>({ ...h, predictedScore:h._finalScore, mark:h.mark||h._autoMark||'', manualMark:h.manualMark ?? (h.mark && h.mark!==h._autoMark ? h.mark : ''), autoMark:h._autoMark||'' })));
      if (resultTop3Of(snapshot).length || snapshot.horses.some((h:any)=>num(h.finish)!==null)) throw new Error('結果が入力済みです。事前予測として固定できません');
      if(replacing)snapshot.predictionRevisions=[...(replacing.predictionRevisions||[]),{replacedAt:snapshot.updatedAt,reason:'取得データの補完・更新',predictionLock:clone(replacing.predictionLock)}];
      snapshot.predictionLock = makeLock(snapshot.horses, modelRanked.A, { weights, paceType, learned:globalForPrediction, effectiveLearned, learningCount:learningRaces.length, learnedThrough:learningRaces.at(-1)?.resultUpdatedAt||learningRaces.at(-1)?.completedAt||null, inputVersion:'v12.9.0', sourceFingerprint:options?.fingerprint||null, raceDate, scheduledStart, sourceName, sourceRaceId, gomaAxis, track, distance, surface, raceClass, raceNo, marketOn, decayScale, confidence, dataQuality }, snapshot.updatedAt, {OiPeak3:modelRanked.OiPeak3,NagoyaHeadRecent:modelRanked.NagoyaHeadRecent,SonodaAux:modelRanked.SonodaAux,OiBaseline:modelRanked.OiBaseline,PaceAuto:modelRanked.PaceAuto,PaceOff:modelRanked.PaceOff,StyleFixed:modelRanked.StyleFixed,Training:modelRanked.Training,Balanced:modelRanked.Balanced,Simple85:modelRanked.Simple85,Simple85Core:modelRanked.Simple85Core,UrawaCondition:modelRanked.UrawaCondition,UrawaConditionAux:modelRanked.UrawaConditionAux,ShadowPartnerForm0:modelRanked.ShadowPartnerForm0,ShadowMarket55:modelRanked.ShadowMarket55,ShadowMarket65:modelRanked.ShadowMarket65,ShadowForm180:modelRanked.ShadowForm180});
      snapshot.predictedAt = snapshot.predictionLock.lockedAt;
      snapshot.status = 'pending';
      const next = [snapshot,...live.current.savedRaces.filter((r:any)=>r.id!==id)];
      await persist(next, {}, { deferWrite: !!options?.deferPersist });
      // 保存安定化(2026-12-25): 一括保存中は保存レース一覧の再描画・
      // 全件走査をレースごとに走らせない。live側はpersistで更新済みで、
      // 一覧表示は分割保存時と終了時にまとめて同期する（印・保存内容は不変）。
      if(!options?.deferPersist)setSavedRaces(next);
      setActiveSavedRaceId(id); setResultEntryMode(false);
      if(!options?.deferPersist)flash(replacing?'新しい入力で再予想を保存しました。変更前の固定予想は履歴に残っています':'事前予測を固定して保存しました');
      return {ok:true,id};
    } catch(e) { const error=e instanceof Error ? e.message : '保存に失敗しました';flash(error);return {ok:false,error}; }
    finally { committing.current = false; }
  };

  const loadSavedRace = (race: any, forResult = false) => {
    setRaceName(race.raceName||'');setRaceDate(race.raceDate||'');setStartTime(race.scheduledStart?new Date(race.scheduledStart).toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'}):'');setSourceName(race.sourceName||'');setSourceRaceId(race.sourceRaceId||'');setGomaAxis(normalizeGomaAxis(race.predictionLock?.gomaAxis ?? race.gomaAxis));setMarketOn(!!race.marketOn);
    const legacyRaceNo = String(race.raceNo || race.raceName || "1").match(/(?:^|\D)(1[0-2]|[1-9])(?:R)?(?:\D|$)/)?.[1] || "1";
    setRaceNo(legacyRaceNo);
    setTrack(race.track || "大井");
    setSurface(race.surface==='芝'?'芝':'ダート');
    setDistance(race.distance || "");
    setGoing(race.going || "良");
    setRaceClass(race.raceClass||"");
    setPaceType(race.paceType || "M");
    if (race.weights) setWeights(validWeights(race.weights) ? race.weights : { best: 15, avg5: 50, dist: 15, course: 20 });
    if (race.agariBonus !== undefined) setAgariBonus(race.agariBonus);
    if (race.oddsOn !== undefined) setOddsOn(race.oddsOn);
    if (race.decayScale !== undefined) setDecayScale(race.decayScale);
    if (race.oddsStrength !== undefined) setOddsStrength(race.oddsStrength);
    setHorses(clone(race.horses || []));
    setActiveSavedRaceId(race.id);
    setResultEntryMode(forResult);
    if (forResult) {
      const existingOrder=(race.horses||[]).filter((h:any)=>{const f=num(h.finish); return f!==null&&f>=1&&f<=3;}).sort((a:any,b:any)=>num(a.finish)-num(b.finish)).map((h:any)=>h.umaban).join("-");
      setResultOrderInput(existingOrder);
    } else {
      setResultOrderInput("");
    }
    setSavedRacesOpen(false);
    if (forResult) {
      setTimeout(() => {
        document.getElementById("result-entry-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 80);
    } else {
      window.scrollTo({ top: 0, behavior: "smooth" });
    }
    flash(forResult ? "保存済みレースを読み込みました。1着-2着-3着の馬番を入力してください" : "保存済みレースを読み込みました");
  };

  // 予想タブ内の階層ナビ（会場→レース番号）。保存データから組み立てる表示専用の索引で、
  // 実際の選択は loadSavedRace に委ねるため、入力タブ側のレース選択と常に一致する。
  const batchDraftsCache = useRef<{inbox:any,drafts:any[]}|null>(null);
  const predNav = useMemo(() => {
    const raceNoOf = (r:any):number|null => {
      const direct = Number(r.raceNo);
      if (Number.isFinite(direct) && direct >= 1 && direct <= 12) return direct;
      const m = String(r.raceNo || r.raceName || "").match(/(?:^|\D)(1[0-2]|[1-9])(?:R)?(?:\D|$)/);
      return m ? Number(m[1]) : null;
    };
    const dated = savedRaces.filter((r:any)=>/^\d{4}-\d{2}-\d{2}$/.test(r.raceDate||""));
    const dates = [...new Set(dated.map((r:any)=>r.raceDate))].sort();
    // 表示中レースの日付に保存があればその日、なければ保存データの直近日を対象にする
    const anchor = raceDate && dates.includes(raceDate) ? raceDate : (dates[dates.length-1] || "");
    const byTrack = new Map<string, Map<number, any>>();
    dated.filter((r:any)=>r.raceDate===anchor).forEach((r:any)=>{
      const t = normalizeTrackName(r.track); const n = raceNoOf(r);
      if (!t || n===null) return;
      if (!byTrack.has(t)) byTrack.set(t, new Map());
      const races = byTrack.get(t)!;
      if (!races.has(n)) races.set(n, r); // savedRaces は新しい順なので、同一キーは最新を優先
    });
    const tracks = NAR_TRACKS.filter((t)=>byTrack.has(t));
    // 保存再開対応(2026-12-25): 取込済みファイルのうち未保存のレースを
    // 数える。会場タブに名古屋等が出ないとき、それが「未保存」だと
    // 分かるように案内を出すため（表示専用）。
    let missing: {track:string,raceNo:number}[] = [];
    if (batchInbox && anchor) {
      if (batchDraftsCache.current?.inbox !== batchInbox) {
        try { batchDraftsCache.current = { inbox: batchInbox, drafts: prepareBatch(batchInbox).drafts }; }
        catch { batchDraftsCache.current = { inbox: batchInbox, drafts: [] }; }
      }
      const savedKeys = new Set(dated.filter((r:any)=>r.raceDate===anchor).map((r:any)=>eventKey(r)));
      missing = batchDraftsCache.current.drafts
        .filter((d:any)=>d.meta.raceDate===anchor && !savedKeys.has(eventKey(d.meta)))
        .map((d:any)=>({ track: d.meta.track, raceNo: Number(d.meta.raceNo) }));
    }
    return { anchor, tracks, byTrack, missing };
  }, [savedRaces, raceDate, batchInbox]);
  const predNavCurrent = predNav.anchor && predNav.anchor===raceDate ? normalizeTrackName(track) : "";
  const predNavTrack = predNavCurrent && predNav.tracks.includes(predNavCurrent) ? predNavCurrent : (predNav.tracks[0] || "");
  const predNavRaces: [number, any][] = predNavTrack ? [...(predNav.byTrack.get(predNavTrack)?.entries() || [])].sort((a,b)=>a[0]-b[0]) : [];
  // 予想ページ刷新(2026-12-29): レースタブの発走時刻・次のレース強調と、
  // 全馬ランキング表の行データ。表示専用で印・順位・保存は不変。
  const startTimeOf=(r:any)=>r?.scheduledStart?new Date(r.scheduledStart).toLocaleTimeString('en-GB',{timeZone:'Asia/Tokyo',hour:'2-digit',minute:'2-digit'}):null;
  const predNextRaceNo=nextRaceNo(predNavRaces.map(([n,r])=>({raceNo:n,startTime:startTimeOf(r)})),predNav.anchor,new Date(nowTick));
  const predRows=rankingRows(ranked);
  const predMinutesLeft=minutesUntilStart(raceDate,startTime,new Date(nowTick));
  const predIsNext=predNextRaceNo!==null&&predNavTrack===predNavCurrent&&Number(raceNo)===predNextRaceNo;
  const predHardness=hardnessLabel(raceAnalytics.label,predRows[0]?.winRate,predRows[1]?.winRate);
  const predSavedLabel=savedAtLabel(displayedLock?.lockedAt,raceDate);
  const goPredVenue = (t:string) => {
    const races = predNav.byTrack.get(t);
    if (!races || !races.size) return;
    const cur = Number(raceNo);
    const target = (Number.isFinite(cur) && races.get(cur)) || [...races.entries()].sort((a,b)=>a[0]-b[0])[0][1];
    if (target && target.id !== activeSavedRaceId) loadSavedRace(target, false);
  };

  const applyHistoryDetails = async (zip:any, restore:boolean) => {
    if (automaticSave.current) await automaticSave.current;
    if (!storageReady || committing.current) throw new Error('保存処理中です。完了後に再試行してください');
    committing.current = true;
    try {
      const {applyDetailZip}=await import('./historyDetailActions');
      const next = await applyDetailZip(live.current.savedRaces, zip, restore);
      if (next.count) { await persist(next.records); setSavedRaces(next.records); }
      return next.count;
    } finally { committing.current = false; }
  };

  const deleteSavedRace = async (_id: string) => {
    flash('既存レースの保護を有効にしています。レースは削除されません');
  };

  function replayLearning(records: any[]) {
    const eligible = chronological(records.filter(r=>r.status==='completed' && !resultIssues(r).length&&verifiedBeforeStart(r)&&learningCompatible(r.predictionLock,predictionBuild)).map(predictionView));
    let next:any = { ...DEFAULT_LEARNED };
    const history:any[] = [], details = new Map<string,any>();
    eligible.forEach((r:any) => {
      const res = learnFromRace((r.horses || []).filter(h=>!nonStarter(h)), r.paceType || 'M', next);
      next = res.next;
      details.set(r.id, res.changes);
      history.push({ raceId:r.id, title:r.title, processedAt:new Date().toISOString(), resultAt:r.firstCompletedAt||r.completedAt, changes:res.changes, noChange:!Object.keys(res.changes).length, replayed:true, version:'v12.0', predictionSource:r.predictionLock?'prospective-lock':'legacy-approximation' });
    });
    return { learned:next, history, count:eligible.length, details };
  };

  const saveResultAndLearn = async () => {
    if (automaticSave.current) await automaticSave.current;
    if (!storageReady || committing.current) { flash('保存処理中です。少し待ってください'); return; }
    const active = live.current.savedRaces.find((r:any)=>r.id===activeSavedRaceId);
    if (!active) { flash('対象レースを保存履歴から読み込んでください'); return; }
    if (active.status==='completed' && resultIssues(active).length) { flash('結果と出走馬が不整合のため自動修正できません。元データは保持されています'); return; }
    const parsed = parseResultOrder(resultOrderInput);
    if (!parsed.ok) { flash(parsed.message); return; }
    committing.current = true;
    try {
      const now = new Date().toISOString();
      const updated = applyResult(active,{track,distance,raceNo,horses,raceDate,sourceRaceId},parsed.order.map(String),now);
      updated.review = buildReview(updated);
      if (resultIssues(updated).length) throw new Error(resultIssues(updated).join(' / '));
      const correction = active.status==='completed' && active.resultOrder!==updated.resultOrder;
      const newProcess = !active.learnedApplied && learningOn&&verifiedBeforeStart(active)&&learningCompatible(active.predictionLock,predictionBuild);
      updated.learnedApplied = active.learnedApplied || newProcess;
      updated.learningChanges = clone(active.learningChanges || {});
      let next = [updated,...live.current.savedRaces.filter((r:any)=>r.id!==active.id)];
      let statePatch:any = { horses:updated.horses };
      const processed = next.filter(r=>r.status==='completed' && r.learnedApplied && !resultIssues(r).length).length;
      const batchBoundary = newProcess;
      if ((correction && active.learnedApplied) || batchBoundary) {
        const replay = replayLearning(next);
        // Result corrections replace old contributions by replaying, rather than learning twice.
        next = next.map((r:any) => replay.details.has(r.id) ? { ...r, learnedApplied:true, learningAudit:[...(r.learningAudit||[]),{at:now, previousChanges:clone(r.learningChanges||{}),reason:correction?'v12-result-correction':'v12-result-update'}], learningChanges:replay.details.get(r.id), learningNoChange:!Object.keys(replay.details.get(r.id)).length } : r);
        statePatch = { ...statePatch, learned:replay.learned, historyCount:replay.count, learningHistory:[...learningHistory,{raceId:active.id,at:now,kind:correction?'result-correction-replay':'result-replay',count:replay.count,values:replay.learned}] };
      } else if (newProcess) {
        statePatch = { ...statePatch, historyCount:processed, learningHistory:[...learningHistory,{raceId:active.id,title:active.title,at:now,changes:{},noChange:true,version:'v12.0',predictionSource:active.predictionLock?'prospective-lock':'legacy-approximation'}] };
        updated.learningNoChange = true;
      }
      await persist(next,statePatch);
      setSavedRaces(next); setHorses(updated.horses);
      if (statePatch.learned) setLearned(statePatch.learned);
      if (statePatch.historyCount!==undefined) setHistoryCount(statePatch.historyCount);
      if (statePatch.learningHistory) setLearningHistory(statePatch.learningHistory);
      setResultEntryMode(false); setSavedRacesOpen(true);
      flash(correction?'結果修正を保存しました。固定予測と旧結果の履歴は保持されています':'結果を保存しました。予測は変更されていません');
    } catch(e) { flash(e instanceof Error ? e.message : '保存に失敗しました。学習状態は変更していません'); }
    finally { committing.current = false; }
  };

  const relearnAllCompleted = async () => {
    if (automaticSave.current) await automaticSave.current;
    if (!storageReady || committing.current) { flash('保存処理中です'); return; }
    committing.current = true;
    try {
      const replay = replayLearning(live.current.savedRaces);
      if (!replay.count) throw new Error('整合する結果確定レースがありません');
      const now = new Date().toISOString();
      const next = live.current.savedRaces.map((r:any)=> replay.details.has(r.id) ? { ...r,learnedApplied:true,learningAudit:[...(r.learningAudit||[]),{at:now,previousChanges:clone(r.learningChanges||{}),reason:'manual-replay'}],learningChanges:replay.details.get(r.id),learningNoChange:!Object.keys(replay.details.get(r.id)).length } : r);
      const history = [...learningHistory,{at:now,kind:'full-replay',count:replay.count,values:replay.learned}];
      await persist(next,{learned:replay.learned,historyCount:replay.count,learningHistory:history});
      setSavedRaces(next); setLearned(replay.learned); setHistoryCount(replay.count); setLearningHistory(history);
      flash(`${replay.count}件を時系列で再学習しました。不整合データは保持して対象外にしています`);
    } catch(e) { flash(e instanceof Error ? e.message : '保存に失敗しました'); }
    finally { committing.current = false; }
  };

  const setW = (key, val) => setWeights((w) => ({ ...w, [key]: Number(val) }));

  const colHeaderCls = "px-2 py-2 text-xs font-bold text-gray-600 whitespace-nowrap border-b border-gray-300";
  const cellBase = "px-2 py-1.5 text-sm text-center border-b border-gray-100 whitespace-nowrap";

  const visibleScanTypes = SCAN_TYPES.filter(([type])=>COMMENT_TRAINING_TRACKS.includes(track) || !["comment","training"].includes(type));
  const activeScan = visibleScanTypes.find(([type])=>type===scanActiveType) || visibleScanTypes[0];

  const applyScanTexts = (jumpToResults = false) => {
    if (scanText.race) { setActiveSavedRaceId(null); setResultEntryMode(false); setResultOrderInput(''); }
    let next=scanText.race ? [] : horses.map(h=>({...h}));
    // 先に馬の母体を作る。詳細(form)を先に解析すると、馬がまだ存在せず脚質が全件未取得になるため順序を固定。
    if(scanText.race) next=parseRaceText(scanText.race,next);
    if(scanText.standard) next=parseIndexText(scanText.standard,next,false);
    if(scanText.recent) next=parseIndexText(scanText.recent,next,true);
    if(scanText.form) next=parseFormText(scanText.form,next);
    if(scanText.pace) next=parsePaceText(scanText.pace,next) || next;
    if(scanText.training) next=parseTrainingText(scanText.training,next);
    if(scanText.comment) next=parseCommentText(scanText.comment,next);
    // 今回レースの取消・除外は指数テキスト側で再追加されても最終予想対象から外す。
    const inactive = new Set();
    if (scanText.race) {
      const rl = String(scanText.race).replace(/\r/g, "").split("\n").map(x=>x.trim()).filter(Boolean);
      for (let i=0;i<rl.length;i+=1) if (/^\d{1,2}$/.test(rl[i])) {
        const n=rl[i]; const look=rl.slice(i+1,i+4).join(" ");
        if (/取消|除外/.test(look)) inactive.add(String(n));
      }
    }
    next = next.map(h=>inactive.has(String(h.umaban))?{...h,raceStatus:'取消'}:h);
    setHorses(next);
    flash(`${next.filter((h)=>h.name && h.umaban).length}頭へテキストを反映しました`);
    if (jumpToResults) setTimeout(()=>document.getElementById("result-section")?.scrollIntoView({behavior:"smooth",block:"start"}),80);
  };

  const applySourceDraft = (draft) => {
    const {sources,meta}=draft;
    const inputContext={track:meta.track,surface:meta.surface==='芝'?'芝':'ダート',distance:meta.distance,raceClass:meta.raceClass||raceClassFromName(meta.raceName)};
    const allowed=['umaban','name','sex','jockey','weight','odds','ninki','bodyChange','raceStatus'];
    let next=sources.race.rows.map(row=>({...emptyHorse(),...Object.fromEntries(allowed.map(k=>[k,String(row[k]??'')])),finish:'',actualFinish:null}));
    if(sources.standard)next=next.map(h=>({...h,...indexFields(sources.standard.rows.find(r=>r.umaban===h.umaban))}));
    if(sources.recent)next=next.map(h=>({...h,...indexFields(sources.recent.rows.find(r=>r.umaban===h.umaban),true)}));
    if(sources.form){next=parseFormText(sources.form.text,next,inputContext);next=next.map(h=>({...h,...structuredFormFields(sources.form.rows.find(r=>r.umaban===h.umaban),meta)}));}
    if(sources.training?.representation==='structured-workouts-v1'){const fields=structuredTrainingFields(sources.training,sources.form);next=next.map(h=>({...h,...fields.get(h.umaban)}));}
    else if(sources.training)next=parseTrainingText(sources.training.text,next,inputContext);
    if(sources.comment)next=parseCommentText(sources.comment.text,next,inputContext);
    // Source timestamps remain input provenance, never a pre-race prediction timestamp.
    // 市場(オッズ・人気)は採点設定と独立に保存する。再取得で欠けていても、既存の市場情報を空データで上書きしない。
    const sameRace=horses.length>0&&String(sourceRaceId)===String(draft.sourceRaceId)&&raceDate===meta.raceDate&&track===meta.track&&String(raceNo)===String(meta.raceNo);
    const existingMarket=sameRace?snapshotFromHorses(horses):null;
    const marketMerge=mergeMarketSnapshots(existingMarket,draft.market||null);
    if(marketMerge.adopted==='existing'&&existingMarket)next=keepExistingMarketOnHorses(next,horses);
    const marketEntry=marketSourceEntry(marketMerge.snapshot);
    next=next.map(h=>({...h,inputSources:[...Object.values(sources).map((p:any)=>({kind:p.kind,url:p.url,capturedAt:p.capturedAt})),...(marketEntry?[marketEntry]:[])],finish:'',actualFinish:null}));
    setActiveSavedRaceId(null);setResultEntryMode(false);setResultOrderInput('');setRevisionOf(null);
    setRaceDate(meta.raceDate);setStartTime(meta.startTime||'');setTrack(meta.track);setDistance(meta.distance);setSurface(inputContext.surface);setRaceNo(meta.raceNo);setRaceName(meta.raceName||'');setRaceClass(inputContext.raceClass);
    const goingMap={'稍':'稍重','不':'不良'};setGoing(goingMap[meta.going]||(['良','稍重','重','不良'].includes(meta.going)?meta.going:'未確認'));
    setSourceName(sources.training?.representation==='structured-workouts-v1'?'netkeiba / 地方専門紙':sources.training||sources.comment?'netkeiba / 競馬ブック':'netkeiba');setSourceRaceId(draft.sourceRaceId);setGomaAxis(normalizeGomaAxis(draft.gomaAxis));
    const providerPace=sources.race.paceText?.match(/ペース\s*([SMH])/);setPaceType(providerPace?.[1]||'AUTO');
    const texts={race:sources.race.text,standard:sources.standard?.text||'',recent:sources.recent?.text||'',form:sources.form?.text||'',pace:sources.race.paceText||'',training:sources.training?.text||'',comment:sources.comment?.text||''};
    // Keep provider text and collection timestamps with the imported draft.
    setScanText(texts);setHorses(next);setScanOpen(true);
    if(!batchRunning.current)flash(`${next.length}頭を照合して入力しました。未取得項目は空欄です`);
  };

  const applyBatchResults = async (batch) => {
    if(automaticSave.current)await automaticSave.current;
    if(!storageReady || committing.current)throw new Error('保存処理中または保存領域が未準備です。再試行してください');
    committing.current=true;
    try{
      const now=new Date().toISOString();
      const plan=planResultImport(live.current.savedRaces,batch,now);
      if(!plan.actions.length)throw new Error('反映できる未登録結果がありません');
      const updates=new Map<string,any>(plan.actions.map(a=>[a.id,{...a.updated,learnedApplied:learningOn||!!live.current.savedRaces.find(r=>r.id===a.id)?.learnedApplied}]));
      let next=live.current.savedRaces.map(r=>updates.get(r.id)||r);
      let patch:any={};
      if(learningOn){
        const replay=replayLearning(next);
        next=next.map(r=>updates.has(r.id)?{...r,learnedApplied:true,learningChanges:replay.details.get(r.id)||{},learningNoChange:!Object.keys(replay.details.get(r.id)||{}).length}:r);
        patch={learned:replay.learned,historyCount:replay.count,learningHistory:[...learningHistory,{at:now,kind:'batch-result-replay',count:replay.count,values:replay.learned,resultIds:[...updates.keys()]}]};
      }
      next=next.map(r=>updates.has(r.id)?{...r,review:buildReview(r)}:r);
      for(const r of next.filter(r=>updates.has(r.id)))if(resultIssues(r).length)throw new Error(resultIssues(r).join(' / '));
      const active=next.find(r=>r.id===activeSavedRaceId&&updates.has(r.id));
      if(active)patch.horses=active.horses;
      await persist(next,patch);
      setSavedRaces(next);
      if(active){setHorses(active.horses);setResultEntryMode(false);}
      if(patch.learned)setLearned(patch.learned);
      if(patch.historyCount!==undefined)setHistoryCount(patch.historyCount);
      if(patch.learningHistory)setLearningHistory(patch.learningHistory);
      flash(`確定結果${updates.size}件を反映しました。予想順位は保持されています`);
      return {updated:updates.size,learned:learningOn};
    }finally{committing.current=false;}
  };

  const startBatchPrediction = (drafts, options:any = {}) => {
    if(batchTask || !storageReady)return;
    batchCancel.current=false;batchRunning.current=true;setBatchSummary(null);
    setBatchTask({id:crypto.randomUUID(),drafts,options,index:0,phase:'load',results:[],sinceFlush:0});
  };
  useEffect(()=>{
    if(!batchTask)return;
    const task=batchTask,draft=task.drafts[task.index];
    // 終了・中止のどちらでも、遅延させた保存を最後に1回書いてから閉じる。
    const finish=async(results,cancelled=false)=>{
      let finalResults=results;
      if(deferredPersist.current){
        setBatchFlushing(true);
        const flushed=await flushDeferredPersist();
        setBatchFlushing(false);
        if(!flushed.ok)finalResults=[...results,{ok:false,label:'保存',error:`計算済みレースの保存に失敗しました（画面上には保持されています。自動保存が再試行します）: ${flushed.error}`}];
      }
      batchRunning.current=false;
      setSavedRaces(live.current.savedRaces);
      setBatchSummary({total:task.drafts.length,results:finalResults,cancelled});
      setBatchTask(null);
    };
    if(batchCancel.current){void finish(task.results,true);return;}
    if(task.phase==='load'){
      applySourceDraft(draft);
      setBatchTask({...task,phase:'save'});
      return;
    }
    const token=`${task.id}:${task.index}`;
    if(batchSaving.current===token)return;
    batchSaving.current=token;
    (async()=>{
      let result;
      if(sourceDetailIssues(draft).length&&!task.options?.allowIncompleteDetails)result={ok:false,error:'過去走詳細の取得不足です。補完するか、詳細不足を確認して暫定保存を選んでください'};
      else if(missingSupplemental(draft).length&&!task.options?.allowIncomplete)result={ok:false,error:'調教・厩舎コメントが未取得です。補完版を読み込むか、未取得を承知して保存を選んでください'};
      else if((!draft.market||draft.market.status!=='complete')&&!task.options?.allowIncompleteMarket)result={ok:false,error:'オッズ未完備です。市場混合なしで固定されることを確認して保存を選ぶか、オッズ完備版を読み込んでください'};
      else if(!draft.meta.startTime)result={ok:false,error:'発走時刻が未取得のため、一括保存しませんでした'};
      else if(sourceRaceId!==draft.sourceRaceId || raceDate!==draft.meta.raceDate || track!==draft.meta.track || raceNo!==draft.meta.raceNo || horses.length!==draft.sources.race.roster.length)result={ok:false,error:'入力の反映を確認できず保存しませんでした'};
      else result=await saveRaceForLater({updateDraft:task.options?.updateExisting&&savedForDraft(live.current.savedRaces,draft).length?draft:null,fingerprint:sourceFingerprint(draft),deferPersist:true}) || {ok:false,error:'保存処理中または保存領域が未準備です。再試行してください'};
      const results=[...task.results,{...result,label:`${draft.meta.track}${draft.meta.raceNo}R`}];
      const isLast=task.index+1>=task.drafts.length;
      const step=advanceBatchFlush({sinceFlush:task.sinceFlush||0},{success:!!result.ok,isLast,cancelled:batchCancel.current});
      // 保存安定化2(2026-12-29): 途中の全件flushはしない。計算済みレースは
      // 1件ずつジャーナルへ書かれているため、途中で落ちても再起動時に
      // 復元できる。アーカイブ書き込みは終了時に1回だけ（256分割の
      // 変更バケットのみ）行い、途中flushによる再描画・再計算も止める。
      // 保存安定化(2026-12-25): レースごとにブラウザへ息継ぎを入れ、
      // 進捗表示の描画とメモリ回収の機会を作る（計算結果は不変）。
      await new Promise(resolve=>setTimeout(resolve,30));
      if(batchCancel.current || isLast)await finish(results,batchCancel.current);
      else setBatchTask({...task,index:task.index+1,phase:'load',results,sinceFlush:step.state.sinceFlush});
    })().catch(e=>{void finish([...task.results,{ok:false,label:`${draft.meta.track}${draft.meta.raceNo}R`,error:e.message}],true);});
  },[batchTask]);

  if (!loaded) return <main className="min-h-screen bg-gray-100 p-6 text-gray-900"><h1 className="text-lg font-bold">地方競馬AI予想帳</h1><p role="status" className="mt-4">読み込んでいます…</p><p className="mt-2 text-xs">更新 2026-12-29・保存安定化2（予想ページ刷新・精度修正v13.1）</p></main>;

  return (
    <div className={`nar-app min-h-screen text-gray-900 pb-28${nightMode?' night':''}`}>
      <fieldset disabled={!!batchTask} className="contents">
      <header className="workspace-header"><div className="workspace-header-inner"><div className="workspace-brand"><span className="brand-emblem" aria-hidden="true"><PixelHorse size={29}/></span><div><b>NAR <span>NOTE</span></b><small>地方競馬AI予想帳</small></div></div><span className="header-personal">PERSONAL RACING JOURNAL</span><span style={{fontSize:10,opacity:.65,whiteSpace:'nowrap'}}>更新 2026-12-29・保存安定化2（予想ページ刷新・精度修正v13.1）</span>{archiveState==='loading'&&<span role="status" style={{fontSize:10,whiteSpace:'nowrap',background:'#fff3cd',borderRadius:999,padding:'2px 8px'}}>保存レース読込中…</span>}<button type="button" className="theme-toggle" onClick={()=>setNightMode(v=>!v)} aria-label={nightMode?"昼表示に切り替え":"夜表示に切り替え"}>{nightMode?"☀ 昼表示":"☾ 夜表示"}</button>{status&&<span role="status" className="header-status">{status}</span>}</div></header>
      <nav className="workspace-nav" aria-label="メインメニュー"><div><button aria-current={workspaceView==='race'?'page':undefined} onClick={()=>{setWorkspaceView('race');window.scrollTo({top:0,behavior:'smooth'});}}>入力</button><button aria-current={workspaceView==='prediction'?'page':undefined} onClick={()=>{setWorkspaceView('prediction');window.scrollTo({top:0,behavior:'smooth'});}}>予想</button><button aria-current={workspaceView==='performance'?'page':undefined} onClick={()=>{setWorkspaceView('performance');window.scrollTo({top:0,behavior:'smooth'});}}>成績を見る</button><button onClick={()=>{setWorkspaceView('race');setTimeout(()=>document.getElementById('import-section')?.scrollIntoView({behavior:'smooth'}),0);}}>データ読込</button><button onClick={()=>{setWorkspaceView('race');setSavedRacesOpen(true);setTimeout(()=>document.getElementById('saved-section')?.scrollIntoView({behavior:'smooth'}),0);}}>保存データ</button></div></nav>
      {workspaceView==='performance'&&<Suspense fallback={<div className="dashboard-loading" role="status">成績を集計しています…</div>}><PerformanceDashboard records={savedRaces} onBack={()=>setWorkspaceView('race')}/></Suspense>}
      {workspaceView==='prediction'&&(
      <section className="race-workspace prediction-workspace">
      <div className="race-intro"><div><span className="eyebrow">PREDICTION / 印と順位</span><h1>予想</h1><p>{raceDate||'開催日を選択'} <span>／</span> {track} {raceNo}R {raceName&&`${raceName} `}{distance&&`${distance}m`}{going&&` ／ 馬場 ${going}`}</p></div><button className="insight-link" onClick={()=>{setWorkspaceView('race');window.scrollTo({top:0,behavior:'smooth'});}}>入力へ戻る <span>↗</span></button></div>
      {predNav.tracks.length>0&&(
      <div className="pred-nav mx-3 mt-3">
        <div className="pred-nav-head"><span className="pred-nav-label">会場・レースを選ぶ</span><span className="pred-nav-date">{predNav.anchor}{predNav.anchor!==raceDate&&' の保存データから表示'}</span></div>
        {predNav.missing.length>0&&<p role="alert" style={{margin:'0 0 8px',padding:'8px 10px',borderRadius:10,background:'#fff3cd',color:'#664d03',fontSize:12,fontWeight:700}}>取込済みで未保存のレースが{predNav.missing.length}件あります（{[...new Set(predNav.missing.map((m)=>m.track))].map((t)=>`${t}${predNav.missing.filter((m)=>m.track===t).length}R`).join('・')}）。会場・レースタブには保存済みだけが出ます。「データ読込」から続きを保存してください。</p>}
        <div className="pred-nav-row" role="tablist" aria-label="会場">
          {predNav.tracks.map((t)=><button key={t} type="button" role="tab" className="pred-chip" aria-current={t===predNavCurrent?'true':undefined} onClick={()=>goPredVenue(t)}>{t}</button>)}
        </div>
        {predNavTrack&&<div className="pred-venue-head"><span className="pred-venue-dot" aria-hidden="true" /><b>{predNavTrack}</b><span>{predNavRaces.length}レース</span></div>}
        {predNavRaces.length>0&&(
        <div className="pred-nav-row races" role="tablist" aria-label="レース番号">
          {predNavRaces.map(([n,r])=>{const s=r.predictionLock?shobuFromLock(r.predictionLock):null;const isShobu=s?.status==='shobu';const st=startTimeOf(r);const isNext=n===predNextRaceNo;return <button key={n} type="button" role="tab" className={`pred-chip race${isNext?' next':''}`} aria-current={(r.id===activeSavedRaceId||(predNavTrack===predNavCurrent&&predNavCurrent!==''&&n===Number(raceNo)))?'true':undefined} aria-label={isShobu?`${n}R 勝負レース`:isNext?`${n}R 次のレース`:undefined} title={isShobu?`${r.raceName?`${r.raceName} ／ `:''}🔥勝負レース（検証中）：◎${s.headUmaban}番 Combined勝率${s.headProbability!==null?(s.headProbability*100).toFixed(1):'-'}%・ごま軸${s.gomaAxis}番と一致（表示のみ）`:(r.raceName||undefined)} onClick={()=>{if(r.id!==activeSavedRaceId)loadSavedRace(r,false);}}><span className="pred-chip-main">{n}R{isNext&&<span className="pred-next-badge" aria-hidden="true">次</span>}{isShobu&&<span aria-hidden="true">🔥</span>}</span>{st&&<span className="pred-chip-time">{st}</span>}</button>;})}
        </div>)}
      </div>
      )}
      {predRows.length > 0 ? (<>
        <div className={`pred-card mx-3 mt-3${predIsNext?' next':''}`}>
          <div className="pred-card-head">
            <span className="pred-race-badge">{raceNo}R</span>
            {predIsNext&&<span className="pred-next-label">次のレース</span>}
            <span className="pred-race-name">{raceName||`${track} ${raceNo}R`}</span>
            <span className={`pred-hardness${predHardness==='1強'?' strong':''}`}>{predHardness}</span>
            {startTime&&<span className="pred-start">{startTime}<small>発走</small></span>}
            {predMinutesLeft!==null&&predMinutesLeft>=2&&<span className="pred-deadline">締切まで {predMinutesLeft-2} 分</span>}
            {predMinutesLeft!==null&&predMinutesLeft<2&&predMinutesLeft>=-60&&<span className="pred-deadline">締切済み</span>}
          </div>
          <div className="pred-card-sub">
            <span>{surface==='芝'?'芝':'ダ'}{distance}m・{predRows.length}頭{going&&going!=='未確認'?`・馬場${going}`:''}</span>
            {startTime&&shiftTime(startTime,-10)&&<span className="pred-bet-time">買い目 {shiftTime(startTime,-10)}</span>}
            <span className="pred-saved">{predSavedLabel?`予想 ${predSavedLabel}`:'未保存（現在の計算）'}</span>
          </div>
          <div className="pred-table-wrap">
          <table className="pred-table">
            <thead><tr><th>印</th><th>馬番</th><th className="pred-th-name">馬名</th><th>勝率</th><th>3着内</th><th>人気</th><th>単勝</th><th>期待値</th><th>着</th></tr></thead>
            <tbody>
              {predRows.map((r)=>{const fc=r.frame?FRAME_COLORS[r.frame]:{bg:'#eee',text:'#111',border:'#999'};return <tr key={`pred-row-${r.id}`} className={r.status?'pred-row-out':r.rank!==null&&r.rank<=2?'pred-row-top':''}>
                <td className="pred-mark">{r.mark||''}</td>
                <td><span className="pred-frame" style={{backgroundColor:fc.bg,color:fc.text,borderColor:fc.border}}>{r.umaban}</span></td>
                <td className="pred-name">{r.name}{r.status&&<span className="pred-status">{r.status}</span>}</td>
                <td className="pred-num strong">{formatPct(r.winRate)}</td>
                <td className="pred-num">{formatPct(r.placeRate)}</td>
                <td className="pred-num">{r.ninki??'-'}</td>
                <td className="pred-num">{formatOdds(r.odds)}</td>
                <td className={`pred-num${r.ev!==null&&r.ev>=1?' pred-ev-hot':''}`}>{formatEv(r.ev)}</td>
                <td className="pred-num">{r.finish??'-'}</td>
              </tr>;})}
            </tbody>
          </table>
          </div>
          <p className="pred-card-note">勝率・3着内は未校正のモデル参考率（全馬合計 勝率100%・3着内300%）。期待値＝勝率×単勝。{ranked.some((h:any)=>h._formOnlyRanking)?'タイム指数がない開催のため過去走フォーム点のみで順位付け（参考）。':''}保存済みレースは保存時の計算のまま{predictionDisplay.marklessLockFallback?'（このレースは保存時に印がなかったため現在の計算で表示）':''}。</p>
        </div>
        <details className="pred-details mx-3 mt-3">
          <summary>詳細（波乱度・展開予想図・参考パネル）</summary>
        <div className="pred-readable mx-3 mt-3 rounded-xl border border-rose-200 bg-white p-3 shadow-sm">
          <div className="font-black text-rose-900">🌊 波乱度</div>
          <div className="mt-1 flex items-end gap-2"><span className="text-4xl font-black text-rose-600">{raceAnalytics.chaos}</span><span className="pb-1 text-lg font-black">{raceAnalytics.label}</span></div>
          <div className="mt-2 h-2 overflow-hidden rounded bg-gray-100"><div className="h-full bg-rose-500" style={{width:`${raceAnalytics.chaos}%`}} /></div>
          <div className="mt-2 space-y-1 text-[11px] text-gray-600">{raceAnalytics.reasons.slice(0,4).map((r)=><div key={r}>・{r}</div>)}</div>
          {raceAnalytics.bets.length > 0 && <div className="mt-3 rounded-lg bg-amber-50 p-2"><div className="text-[11px] font-black text-amber-900">参考買い目</div>{raceAnalytics.bets.map((b)=><div key={b} className="mt-1 text-xs font-bold text-amber-800">{b}</div>)}</div>}
        </div>
        {flowPrediction.stages.length > 0 && (
        <div className="pred-readable mx-3 mt-3 rounded-xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between gap-2"><div className="font-black text-slate-900">🏇 展開予想図</div><span className="pred-ref">参考表示・印には未反映</span></div>
          <div className="mt-2 flex flex-wrap gap-2 text-[11px] font-bold">
            <span className="flow-chip">ペース {flowPrediction.paceLabel}（{flowPrediction.paceScore}）</span>
            <span className="flow-chip">逃げ候補 {flowPrediction.escapeCount}頭</span>
            <span className="flow-chip">逃・先 {flowPrediction.frontCount}頭</span>
            <span className="flow-chip">前方勢 {flowPrediction.forwardCount}頭</span>
            <span className="flow-chip">4角先頭圏 {flowPrediction.leaders.map((h:any)=>`${h.umaban}${h.name||""}`).join("・")||"未判定"}</span>
          </div>
          <FlowDiagram flowPrediction={flowPrediction} flowFocusId={flowFocusId} setFlowFocusId={setFlowFocusId} />
          <div className="pred-summary mt-3">{flowPrediction.summary}</div>
          <div className="mt-2 grid gap-2 sm:grid-cols-2">
            <div className="flow-benefit"><div className="flow-benefit-head">展開利候補（参考）</div><div className="mt-1 flex flex-wrap gap-1">{flowPrediction.beneficiaries.map((h:any)=><span key={`pben-${h.id}`} className="flow-benefit-chip">{h.umaban} {h.name}</span>)}</div></div>
            <div className="flow-risk"><div className="flow-risk-head">展開不利懸念（参考）</div><div className="mt-1 flex flex-wrap gap-1">{flowPrediction.risks.map((h:any)=><span key={`prisk-${h.id}`} className="flow-risk-chip">{h.umaban} {h.name}</span>)}</div></div>
          </div>
          <p className="pred-note mt-2">ペース判定は2026-12-23に実通過順154Rで較正（S18%/M63%/H19%）。単騎逃げは馬券内54%（市場織り込み済み）、前方勢6頭以上の差追は14.9%、内枠1-2の差追は19.0%と低め。表示のみで印には未反映です。</p>
        </div>
        )}
        <OiModelPanel horses={ranked} meta={{track,distance}} locked={!!displayedLock}/>
        <VenueModelPanel horses={ranked} meta={{track,distance}} locked={!!displayedLock}/>
        <CombinedReferencePanel probabilities={combinedProbabilities} locked={!!displayedLock} shobu={shobuAssessment}/>
        </details>
        <p className="pred-note mx-3 mt-3">全頭の詳細数値は「入力」タブにあります。この画面の表示は既存の予想計算の結果そのままで、新しい計算は追加していません。</p>
      </>) : (
        <div className="performance-empty mx-3 mt-3">
          <span>🎯</span>
          <h3>まだ予想が表示できません</h3>
          <p>「入力」タブでレース情報と出馬表（指数）を入力すると、ここに本予想の印・順位と各馬の要点がまとめて表示されます。</p>
          <button className="quiet-button" onClick={()=>{setWorkspaceView('race');window.scrollTo({top:0,behavior:'smooth'});}}>入力タブへ</button>
        </div>
      )}
      </section>
      )}
      <section className="race-workspace" hidden={workspaceView!=='race'}>
      <div className="race-intro"><div><span className="eyebrow">TODAY'S RACE / 予想ノート</span><h1>今日の予想</h1><p>{raceDate||'開催日を選択'} <span>／</span> {track} {raceNo}R {distance&&`${distance}m`}</p></div><button className="insight-link" onClick={()=>{setWorkspaceView('performance');window.scrollTo({top:0,behavior:'smooth'});}}>会場・距離の得意を探す <span>↗</span></button></div>
      <div className="race-shortcuts" aria-label="予想画面の移動">{[['race-section','レース設定'],['input-section','テキスト入力'],['result-section','予想'],['horses-section','全頭一覧']].map(([id,label])=><button key={id} onClick={()=>document.getElementById(id)?.scrollIntoView({behavior:'smooth',block:'start'})}>{label}</button>)}<span>{horses.length}頭を比較</span></div>
      {isDeploymentUrl && (
        <div className="mx-3 mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 text-xs leading-relaxed text-amber-900">
          <div className="font-black">⚠ このURLはDeployment固有URLです</div>
          <div className="mt-1">保存データはURLごとに別になります。普段は固定のProductionドメインから開いてください。古いDeploymentのデータは、その古いURLを開いて「全データ保存」→固定URLで「全データ読込」で移せます。</div>
        </div>
      )}

      {/* レース情報 */}
      <div id="race-section" className="scroll-mt-28 bg-white mx-3 mt-3 rounded-2xl shadow-sm border border-gray-200 p-3">
        <div className="grid grid-cols-2 gap-2 mb-2 sm:grid-cols-5">
          <select value={track} onChange={(e) => setTrack(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
            {NAR_TRACKS.map((t) => <option key={t} value={t}>{t}</option>)}
          </select>
          <select value={raceNo} onChange={(e) => setRaceNo(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
            {Array.from({length:12},(_,i)=>String(i+1)).map((n)=><option key={n} value={n}>{n}R</option>)}
          </select>
          <input value={distance} onChange={(e) => setDistance(e.target.value.replace(/\D/g,""))} placeholder="距離(m) 例: 1200" inputMode="numeric" className="border border-gray-300 rounded px-2 py-1.5 text-sm" />
          <select value={going} onChange={(e) => setGoing(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
            {GOINGS.map((x) => <option key={x}>{x}</option>)}
          </select>
          <select value={paceType} onChange={(e) => setPaceType(e.target.value)} className="border border-gray-300 rounded px-2 py-1.5 text-sm">
            {PACE_TYPES.map((x) => <option key={x} value={x}>{x==='AUTO'?'展開 自動（不足時は中立）':`展開 ${x}（指定）`}</option>)}
          </select>
        </div>
        <div className="text-[10px] text-gray-500">地方競馬はダート固定。予想は会場×距離と近5走タイム指数を中心に計算します。</div>
      </div>

      <div className="mx-3 mt-3 rounded-xl bg-white border p-3 text-xs">
        <div className="grid grid-cols-2 gap-2">
          <label>開催日<input aria-label="開催日" type="date" value={raceDate} onChange={e=>setRaceDate(e.target.value)} className="block w-full border p-2" /></label>
          <label>発走時刻（日本時間）<input aria-label="発走時刻" type="time" value={startTime} onChange={e=>setStartTime(e.target.value)} className="block w-full border p-2" /></label>
          <label>参照元<input aria-label="参照元" value={sourceName} onChange={e=>setSourceName(e.target.value)} placeholder="例：出馬表のサイト名" className="block w-full border p-2" /></label>
          <label>元レースID<input aria-label="元レースID" value={sourceRaceId} onChange={e=>setSourceRaceId(e.target.value)} className="block w-full border p-2" /></label>
          <label>レース名<input value={raceName} onChange={e=>setRaceName(e.target.value)} className="block w-full border p-2" /></label>
          <label>クラス<input value={raceClass} onChange={e=>setRaceClass(e.target.value)} className="block w-full border p-2" /></label>
        </div>
        <div className="mt-2">発走時刻が未入力の予想は、時刻未確認の比較へ分けて保存します。</div>
        <label className="block mt-2"><input type="checkbox" checked={marketOn} onChange={e=>setMarketOn(e.target.checked)} /> 人気情報を順位補正に使用（初期値OFF）</label>
        <label className="block mt-2">日付のある近走の半減期間：<input aria-label="近走半減期間" type="number" min="1" max="52" value={decayScale} onChange={e=>setDecayScale(Math.max(1,Math.min(52,Number(e.target.value)||8)))} className="w-16 border" />週。日付なしは出走順で評価。</label>
      </div>

      <DeferredDetails open={evidenceOpen} onOpenChange={setEvidenceOpen} className="mx-3 mt-3 rounded-xl border bg-white p-3" summary={<span className="text-xs font-bold">指数の根拠・転入回数（分かる項目だけ）</span>}>{()=>(<><div className="text-[11px] mt-2">実測回数・最高指数の日付を記録。転入回数が不明なら直近5走からの推定と表示します。空欄を埋める必要はありません。</div><div className="overflow-x-auto"><table className="text-xs"><thead><tr><th>馬番・馬名</th><th>最高指数の日付</th><th>最高の馬場</th><th>距離実測本数</th><th>コース実測本数</th><th>転入後地方出走数</th><th>出走状態</th></tr></thead><tbody>{horses.map(h=><tr key={h.id}><td className="p-2 whitespace-nowrap">{h.umaban} {h.name}</td><td><input type="date" className="border p-1" value={h.bestDate||''} onChange={e=>updateHorse(h.id,'bestDate',e.target.value)}/></td><td><select className="border p-1" value={h.bestSurface||''} onChange={e=>updateHorse(h.id,'bestSurface',e.target.value)}><option value="">未確認</option><option>ダート</option><option>芝</option></select></td>{['distSamples','courseSamples','narStartsSinceTransfer'].map(key=><td key={key}><input className="border p-1 w-16" inputMode="numeric" value={h[key]??''} onChange={e=>updateHorse(h.id,key,e.target.value)}/></td>)}<td><select className="border p-1" value={h.raceStatus||''} onChange={e=>updateHorse(h.id,'raceStatus',e.target.value)}><option value="">出走予定</option><option>取消</option><option>除外</option></select></td></tr>)}</tbody></table></div></>)}</DeferredDetails>

      <DeferredDetails open={uncertaintyOpen} onOpenChange={setUncertaintyOpen} className="mx-3 mt-3 rounded-xl border bg-white p-3 text-xs" summary={<span className="font-bold">入力の根拠・不確実性を確認</span>}>{()=>(<><p className="mt-2">馬体重・増減は採点対象外。自動学習は同版・発走前固定済みの結果のみ。旧記録は保持し、係数は新しい版で1.0から検証します。</p><p className="mt-1">クラス：{raceClass||'未確認'}／新しい版の学習対象：{learningRaces.length}R。品質点は入力の充足で、的中確率ではありません。</p>{horses.filter(h=>!nonStarter(h)).map(h=><div key={h.id} className="border-t mt-2 pt-2"><strong>{h.umaban} {h.name}</strong><p>{uncertainty(h,{raceDate,scheduledStart,distance,surface,raceClass}).join('／')||'追加の不足表示なし（好走保証ではありません）'}</p></div>)}</>)}</DeferredDetails>
      <div id="import-section" className="section-marker"><span className="eyebrow">IMPORT & REVIEW</span><h2>データの読み込み</h2></div>
      <BatchImportPanel records={savedRaces} inbox={batchInbox} onImport={data=>{setBatchInbox(data);setBatchSummary(null);}} onOpen={applySourceDraft} onRun={startBatchPrediction} ready={loaded&&storageReady&&!batchTask} summary={batchSummary} running={!!batchTask} />
      <ModelComparisonPanel records={savedRaces} />
      <WeightLabPanel records={savedRaces} current={weights} onApply={(w:any)=>setWeights(w)} />
      <ResultImportPanel records={savedRaces} onApply={applyBatchResults} ready={loaded&&storageReady&&!batchTask} />

      {/* テキスト一括入力 */}
      <div id="input-section" className="scroll-mt-28 mx-3 mt-3 overflow-hidden rounded-2xl border border-emerald-200 bg-white shadow-sm">
        <button onClick={()=>setScanOpen((v)=>!v)} className="flex w-full items-center justify-between bg-emerald-50 px-4 py-3 text-left">
          <div><div className="font-black text-emerald-900">📝 テキスト一括入力</div><div className="mt-0.5 text-[11px] text-emerald-700">各サイトの表示内容をコピーして、対応する欄へそのまま貼り付けます</div></div>
          <span className="text-emerald-700">{scanOpen ? "▲" : "▼"}</span>
        </button>
        {scanOpen && <div className="p-3">
          <div className="mb-3 flex gap-2 overflow-x-auto pb-1">
            {visibleScanTypes.map(([type,label],idx)=><button
              key={type}
              onClick={()=>setScanActiveType(type)}
              className={`shrink-0 rounded-full border px-3 py-1.5 text-[11px] font-black ${activeScan?.[0]===type ? "border-emerald-600 bg-emerald-600 text-white" : scanText[type]?.trim() ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-gray-200 bg-white text-gray-500"}`}
            ><span className="mr-1 opacity-70">{idx+1}</span>{label}{scanText[type]?.trim()?" ✓":""}</button>)}
          </div>
          {activeScan && (()=>{const [type,label,desc]=activeScan; const idx=visibleScanTypes.findIndex(([t])=>t===type); return <div className="rounded-xl border border-gray-200 bg-gray-50 p-3">
            <div className="flex items-start justify-between gap-2"><div><div className="text-sm font-black text-gray-900">{idx+1}. {label}</div><div className="mt-0.5 text-[10px] text-gray-500">{desc}</div></div><span className={`rounded-full px-2 py-1 text-[9px] font-black ${scanText[type]?.trim()?"bg-emerald-100 text-emerald-700":"bg-gray-200 text-gray-500"}`}>{scanText[type]?.trim()?"入力済み":"未入力"}</span></div>
            <textarea
              rows={type === "form" ? 12 : type === "comment" ? 10 : 8}
              value={scanText[type]}
              onChange={(e)=>setScanText((v)=>({...v,[type]:e.target.value}))}
              placeholder={`${label}のテキストを貼り付け`}
              className="mt-2 w-full rounded-xl border border-gray-300 bg-white p-3 text-[11px] font-mono outline-none focus:border-emerald-500"
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <button disabled={idx<=0} onClick={()=>idx>0&&setScanActiveType(visibleScanTypes[idx-1][0])} className="rounded-lg border border-gray-200 bg-white px-3 py-2 text-[11px] font-bold text-gray-600 disabled:opacity-30">← 前へ</button>
              <div className="text-[10px] font-bold text-gray-400">{idx+1} / {visibleScanTypes.length}</div>
              <button disabled={idx>=visibleScanTypes.length-1} onClick={()=>idx<visibleScanTypes.length-1&&setScanActiveType(visibleScanTypes[idx+1][0])} className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-[11px] font-bold text-emerald-700 disabled:opacity-30">次へ →</button>
            </div>
          </div>})()}
          <div className="mt-3 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
            <button onClick={()=>applyScanTexts(false)} className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white shadow">入力を反映</button>
            <button onClick={()=>applyScanTexts(true)} className="rounded-xl bg-indigo-700 px-4 py-3 text-sm font-black text-white shadow">反映して予想へ</button>
            <button onClick={clearAllScanText} className="rounded-xl border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-600">入力をクリア</button>
          </div>
          <div className="mt-2 text-[10px] leading-relaxed text-gray-500">上の順番で必要なデータだけ貼ればOK。調教評価・厩舎コメントは南関・門別・園田のみ表示され、空欄でも予想できます。</div>
        </div>}
      </div>

      <div className="mx-3 mt-3 rounded-2xl border border-gray-200 bg-white p-3 shadow-sm">
        <div className="grid grid-cols-2 gap-2 sm:flex sm:flex-wrap">
          {!resultEntryMode ? (<>
            <button onClick={() => { setRevisionOf(activeSavedRaceId); setPaceType('AUTO'); setActiveSavedRaceId(null); setResultEntryMode(false); setResultOrderInput(''); setHorses(prev=>prev.map(h=>({ ...Object.fromEntries(Object.entries(cleanInputs(h)).filter(([k])=>!k.startsWith('_') && k!=='predictedScore')),finish:'',actualFinish:null,raceStatus:['取消','除外'].includes(h.raceStatus)?h.raceStatus:'',mark:h.manualMark||'' }))); flash('別の予測として保存できます。以前のレースは保持されています'); }} className="rounded-xl bg-slate-100 px-4 py-3 text-sm font-black text-slate-700">新規レース・再予測</button>
            <button onClick={saveRaceForLater} className="rounded-xl bg-emerald-600 px-4 py-3 text-sm font-black text-white shadow-sm">レースを保存</button>
          </>) : (
            <button onClick={saveResultAndLearn} className="rounded-xl bg-purple-700 px-4 py-3 text-sm font-black text-white shadow-sm">結果保存・学習</button>
          )}
          <button onClick={() => setSavedRacesOpen((v) => !v)} className="rounded-xl bg-slate-800 px-4 py-3 text-sm font-black text-white shadow-sm">保存済み {savedRaces.length ? `(${savedRaces.length})` : ""}</button>
          <button onClick={() => setHorseDbOpen((v)=>!v)} className="rounded-xl bg-violet-700 px-4 py-3 text-sm font-black text-white shadow-sm">馬データベース{horseDbOpen ? ` (${horseDatabase.length})` : ""}</button>
          {!resultEntryMode && <button onClick={autoCompleteCurrentHorses} className="rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-bold text-slate-700">入力を点検</button>}
          {resultEntryMode && <button onClick={() => setResultEntryMode(false)} className="rounded-xl border border-gray-300 bg-white px-3 py-2 text-xs font-bold text-gray-600">結果入力を閉じる</button>}
        </div>
        <details className="mt-2">
          <summary className="cursor-pointer text-[11px] font-bold text-gray-500">その他の操作</summary>
          <div className="mt-2 flex flex-wrap gap-2 border-t border-gray-100 pt-2">
            <button onClick={addHorse} className="rounded-lg bg-blue-700 px-3 py-2 text-xs font-bold text-white">＋1頭追加</button>
            <button onClick={() => setImportOpen((v) => !v)} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-bold">一括貼り付け</button>
            <button onClick={doExport} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-bold">JSON書き出し</button>
            <button disabled={backupBusy} onClick={exportFullBackup} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white">{backupBusy?"バックアップ処理中…":"全データ保存"}</button>
            <button disabled={backupBusy} onClick={importFullBackup} className="rounded-lg border border-indigo-300 bg-white px-3 py-2 text-xs font-bold text-indigo-700">全データ読込</button>
            <div className="w-full text-xs" role="status"><p>{backupMessage}</p>{backupReady&&<a href={backupReady.url} download={backupReady.name} className="mt-2 inline-block rounded-lg bg-emerald-700 px-4 py-3 font-bold text-white">ZIPを端末に保存（{backupReady.count}レース・{(backupReady.bytes/1048576).toFixed(1)}MB）</a>}</div>
            {horses.length > 0 && <button onClick={clearAll} className="rounded-lg border border-red-300 bg-white px-3 py-2 text-xs font-bold text-red-500">全削除</button>}
          </div>
        </details>
      </div>

      {/* AI展開予想図 β */}
      {flowPrediction.stages.length > 0 && (
        <div className="pred-readable mx-3 mt-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <div className="font-black text-slate-900">🏇 AI展開予想図 <span className="flow-beta">β2</span></div>
              <div className="pred-note mt-1">全要素を統合し、スタート→向正面→4角→ゴール前で進出/後退を時間変化させる最頻シナリオ</div>
            </div>
            <div className="flow-pace"><div className="flow-pace-label">ペース</div><div className={`flow-pace-value pace-${flowPrediction.paceLabel}`}>{flowPrediction.paceLabel}</div></div>
          </div>
          <FlowDiagram flowPrediction={flowPrediction} flowFocusId={flowFocusId} setFlowFocusId={setFlowFocusId} />
          <div className="mt-3 grid gap-2 sm:grid-cols-3">
            <div className="flow-read sm:col-span-2"><div className="flow-read-head">AIの読み</div><div className="pred-summary mt-1">{flowPrediction.summary}</div><div className="flow-pace-bar"><div style={{width:`${flowPrediction.paceScore}%`}} /></div><div className="flow-pace-scale"><span>S</span><span>M</span><span>H</span></div></div>
            <div className="flow-read"><div className="flow-benefit-head">展開利候補</div><div className="mt-1 flex flex-wrap gap-1">{flowPrediction.beneficiaries.map((h:any)=><span key={`ben-${h.id}`} className="flow-benefit-chip">{h.umaban} {h.name}</span>)}</div><div className="flow-risk-head mt-2">展開不利懸念</div><div className="mt-1 flex flex-wrap gap-1">{flowPrediction.risks.map((h:any)=><span key={`risk-${h.id}`} className="flow-risk-chip">{h.umaban} {h.name}</span>)}</div></div>
          </div>
        </div>
      )}

      {/* 注目馬・波乱度・学習状況 */}
      {raceAnalytics.marked.length > 0 && (
        <div id="result-section" className="scroll-mt-28 mx-3 mt-3 grid gap-3 lg:grid-cols-3">
          <div className="pred-readable rounded-xl border border-indigo-200 bg-white p-3 shadow-sm lg:col-span-2">
            <div className="mb-2 flex items-center justify-between gap-2"><div><div className="font-black text-indigo-900">🎯 予想結果</div><div className="mt-0.5 text-[10px] text-gray-400">{ranked.some((h:any)=>h._formOnlyRanking)?'タイム指数がない開催のため、過去走フォーム点のみで順位・印を付けています（検証待ち・参考）':'順位は基礎点と近走指数の平均（ブレンド）で決定'}。13頭以上は8頭まで印を表示（保存済みレースは保存時の計算のまま{predictionDisplay.marklessLockFallback?'。ただしこのレースは保存時に印が付いていなかったため、現在の計算で表示しています':''}）</div></div><div className="shrink-0 text-[10px] font-bold text-indigo-500">印順</div></div>
            <div className="space-y-2 sm:hidden">
              {raceAnalytics.marked.map((h)=><div key={`marked-card-${h.id}`} className="pred-horse-row rounded-xl border p-3">
                <div className="flex items-center gap-3"><div className="text-2xl font-black text-indigo-800">{h._displayMark}</div><div className="flex-1 min-w-0"><div className="flex items-center gap-2"><span className="pred-umaban rounded-full px-2 py-0.5 text-xs font-black">{h.umaban}</span><span className="truncate text-sm font-black text-gray-900">{h.name}</span></div><div className="pred-meta mt-1 flex flex-wrap gap-x-3 gap-y-1"><span>総合 <b className="text-gray-900">{h._finalScore?.toFixed(1) ?? "-"}</b></span><span className="text-rose-700">未校正WIN <b>{h._winRate!==undefined?`${Math.round(Number(h._winRate)*100)}%`:"-"}</b></span><span className="text-emerald-700">未校正PLACE <b>{h._placeRate!==undefined?`${Math.round(Number(h._placeRate)*100)}%`:"-"}</b></span><span>近5走 <b>{h._recentIndex!==null&&h._recentIndex!==undefined?Number(h._recentIndex).toFixed(1):"-"}</b></span><span>同場同距離 {h._recentMeta?.sameCount||0}本</span>{normalizeTrackName(track)==="船橋"&&Math.abs(Number(h._funabashiAdj||0))>=0.05&&<span className="text-cyan-700">船橋補正 {h._funabashiAdj>0?"+":""}{Number(h._funabashiAdj).toFixed(1)}</span>}{normalizeTrackName(track)==="大井"&&![1200,1600].includes(Number(distance))&&h.oiEvidence?.referenceRank!=null&&<span className="text-blue-700">専用参考 {h.oiEvidence.referenceRank}位</span>}{normalizeTrackName(track)!=="大井"&&h.venueEvidence?.referenceRank!=null&&<span className={normalizeTrackName(track)==="盛岡"?"text-purple-700 font-bold":"text-blue-700"}>専用参考 {h.venueEvidence.referenceRank}位</span>}<span>{h.ninki||"-"}人気 / {h.odds||"-"}倍</span>{COMMENT_TRAINING_TRACKS.includes(track)&&<span className="text-orange-700">調教 <b>{h._trainingScore!==null&&h._trainingScore!==undefined?`${h.training||"B"} ${Math.round(Number(h._trainingScore))}点`:"未入力"}</b></span>}{Math.abs(Number(h._headAdj||0))>=0.05&&<span className="text-indigo-700">頭補正 {h._headAdj>0?"+":""}{Number(h._headAdj).toFixed(1)}</span>}{Math.abs(Number(h._himoAdj||0))>=0.05&&<span className="text-emerald-700">ヒモ補正 {h._himoAdj>0?"+":""}{Number(h._himoAdj).toFixed(1)}</span>}</div></div></div>
              </div>)}
            </div>
            <div className="hidden overflow-x-auto sm:block">
              <table className="w-full min-w-[740px] text-xs"><thead><tr className="bg-indigo-50 text-indigo-800"><th className="p-2">印</th><th>馬番</th><th className="text-left">馬名</th><th>総合</th><th>同条件近走</th><th>頭補正</th><th>ヒモ補正</th><th>騎手補正</th><th>調教</th><th>人気</th><th>オッズ</th><th>期待値</th></tr></thead>
              <tbody>{raceAnalytics.marked.map((h)=><tr key={`marked-${h.id}`} className="border-t border-gray-100"><td className="p-2 text-center text-lg font-black">{h._displayMark}</td><td className="text-center font-bold">{h.umaban}</td><td className="font-bold">{h.name}</td><td className="text-center font-black">{h._finalScore?.toFixed(1) ?? "-"}</td><td className="text-center">{h._recentIndex !== null && h._recentIndex !== undefined ? Number(h._recentIndex).toFixed(1) : "-"} <span className="text-[9px] text-gray-400">({h._recentMeta?.sameCount || 0}本)</span></td><td className="text-center">{h._headAdj ? `${h._headAdj>0?"+":""}${Number(h._headAdj).toFixed(1)}` : "0.0"}</td><td className="text-center">{h._himoAdj ? `${h._himoAdj>0?"+":""}${Number(h._himoAdj).toFixed(1)}` : "0.0"}</td><td className="text-center">{h._jockeyLearnAdj ? `${h._jockeyLearnAdj>0?"+":""}${h._jockeyLearnAdj.toFixed(1)}` : "0.0"}</td><td className="text-center">{COMMENT_TRAINING_TRACKS.includes(track) ? (h._trainingScore!==null&&h._trainingScore!==undefined ? `${h.training||"B"} ${Math.round(Number(h._trainingScore))}点` : "未入力") : "—"}</td><td className="text-center">{h.ninki || "-"}</td><td className="text-center">{h.odds || "-"}</td><td className="text-center font-bold">{h._valueScore}</td></tr>)}</tbody></table>
            </div>
          </div>
          <div className="rounded-xl border border-rose-200 bg-white p-3 shadow-sm">
            <div className="font-black text-rose-900">🌊 波乱度</div>
            <div className="mt-1 flex items-end gap-2"><span className="text-4xl font-black text-rose-600">{raceAnalytics.chaos}</span><span className="pb-1 text-lg font-black">{raceAnalytics.label}</span></div>
            <div className="mt-2 h-2 overflow-hidden rounded bg-gray-100"><div className="h-full bg-rose-500" style={{width:`${raceAnalytics.chaos}%`}} /></div>
            <div className="mt-2 space-y-1 text-[11px] text-gray-600">{raceAnalytics.reasons.slice(0,4).map((r)=><div key={r}>・{r}</div>)}</div>
            {raceAnalytics.bets.length > 0 && <div className="mt-3 rounded-lg bg-amber-50 p-2"><div className="text-[11px] font-black text-amber-900">参考買い目</div>{raceAnalytics.bets.map((b)=><div key={b} className="mt-1 text-xs font-bold text-amber-800">{b}</div>)}</div>}
          </div>
        </div>
      )}

      {/* テーブル */}
      <div className="mx-3 mt-3 flex items-center justify-between gap-2">
        <div><div className="text-sm font-black text-slate-800">📋 全頭評価（詳細）</div><div className="text-[10px] text-slate-400">通常は上の予想結果だけ確認し、必要な時にここで数値を修正</div></div>
        <button onClick={()=>document.getElementById("result-section")?.scrollIntoView({behavior:"smooth",block:"start"})} className="shrink-0 rounded-lg border border-indigo-200 bg-indigo-50 px-3 py-2 text-[10px] font-black text-indigo-700">予想へ戻る</button>
      </div>
      <div id="horses-section" className="scroll-mt-28" />
      {desktopLayout&&<DeferredDetails open={desktopInsightsOpen} onOpenChange={setDesktopInsightsOpen} className="mx-3 mt-3 rounded-xl border border-stone-200 bg-white p-3" summary="各馬の蓄積成績（会場・距離・休み明け）">{()=>(<div className="mt-3 grid grid-cols-2 gap-3">{ranked.map(h=><div key={`insight-${h.id}`}><h3 className="mb-1 text-sm font-bold">{h.umaban} {h.name}</h3><HorseInsightCard index={horseInsightIndex} horse={h} meta={{raceDate,track,distance,surface}} /></div>)}</div>)}</DeferredDetails>}
      {!desktopLayout&&<div className="mx-3 mt-3 space-y-2">
        {ranked
          .slice()
          .sort((a,b)=>Number(a.umaban||0)-Number(b.umaban||0))
          .map((h:any)=>{
            const waku = h.umaban && !Number.isNaN(Number(h.umaban)) ? wakuOf(h.umaban) : null;
            const wc = waku ? WAKU_COLORS[waku] : { bg:"#eee", text:"#999", border:"#ccc" };
            return <DeferredDetails key={`mobile-detail-${h.id}`} open={mobileDetailIds.has(String(h.id))} onOpenChange={open=>setMobileDetailIds(prev=>{const next=new Set(prev);open?next.add(String(h.id)):next.delete(String(h.id));return next;})} className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm" summary={<div className="px-3 py-3">
                <div className="flex items-center gap-3">
                  <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border text-sm font-black" style={{background:wc.bg,color:wc.text,borderColor:wc.border}}>{h.umaban||"-"}</span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="text-lg font-black text-indigo-700">{h.mark||h._autoMark||"—"}</span>
                      <span className="truncate text-sm font-black text-slate-900">{isUsableHorseName(h.name)?h.name:"馬名未取得"}</span>
                    </div>
                    <div className="mt-1 flex flex-wrap gap-x-3 gap-y-0.5 text-[10px] text-slate-500">
                      <span>総合 <b className="text-slate-900">{h._finalScore!==null&&h._finalScore!==undefined?Number(h._finalScore).toFixed(1):"-"}</b></span>
                      <span>近5走 <b>{h._recentIndex!==null&&h._recentIndex!==undefined?Number(h._recentIndex).toFixed(1):"-"}</b></span>
                      <span>{h.ninki||"-"}人気 / {h.odds||"-"}倍</span>
                      <span>{h.runningStyle||"脚質未"}</span>{COMMENT_TRAINING_TRACKS.includes(track)&&<span className="text-orange-700">調教 <b>{h._trainingScore!==null&&h._trainingScore!==undefined?`${h.training||"B"} ${Math.round(Number(h._trainingScore))}点`:h.trainingNote?`${h.training||"B"} ${h.trainingScore||"-"}点`:"未入力"}</b></span>}
                    </div>
                  </div>
                  <span className="text-xs text-slate-400">詳細⌄</span>
                </div>
              </div>}>
              {()=>(
              <div className="border-t border-slate-100 p-3">
                <div className="mb-3"><HorseInsightCard index={horseInsightIndex} horse={h} meta={{raceDate,track,distance,surface}} /></div>
                <div className="grid grid-cols-2 gap-2 text-xs">
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] font-bold text-slate-400">馬名</span><input value={h.name||""} onChange={(e)=>updateHorse(h.id,"name",e.target.value)} className="mt-1 w-full bg-transparent font-bold outline-none" placeholder="馬名" /></label>
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] font-bold text-slate-400">印</span><select value={h.mark||""} onChange={(e)=>updateHorse(h.id,"mark",e.target.value)} className="mt-1 w-full bg-transparent font-black text-red-600 outline-none"><option value="">{h._autoMark||"—"}</option>{["◎","○","▲","△","☆","消"].map((m)=><option key={m} value={m}>{m}</option>)}</select></label>
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] font-bold text-slate-400">性齢 / 斤量</span><div className="mt-1 flex gap-2"><input value={h.sex||""} onChange={(e)=>updateHorse(h.id,"sex",e.target.value)} className="w-1/2 bg-transparent outline-none"/><input value={h.weight||""} onChange={(e)=>updateHorse(h.id,"weight",e.target.value)} className="w-1/2 bg-transparent outline-none"/></div></label>
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-[9px] font-bold text-slate-400">騎手</span><input value={h.jockey||""} onChange={(e)=>updateHorse(h.id,"jockey",e.target.value)} className="mt-1 w-full bg-transparent outline-none"/></label>
                </div>
                <div className="mt-2 grid grid-cols-4 gap-1.5">
                  {[["best","最高"],["avg5","5走平均"],["dist","距離"],["course","コース"],["r3","3走"],["r2","2走"],["r1","前走"]].map(([f,l])=><label key={f} className="rounded-lg bg-indigo-50/60 px-2 py-1.5 text-center"><span className="block text-[8px] font-bold text-indigo-400">{l}</span><input value={h[f]??""} onChange={(e)=>updateHorse(h.id,f,e.target.value)} className="mt-0.5 w-full bg-transparent text-center text-xs font-black text-indigo-700 outline-none" placeholder="未"/></label>)}
                  <label className="rounded-lg bg-indigo-50/60 px-2 py-1.5 text-center"><span className="block text-[8px] font-bold text-indigo-400">騎手補正</span><span className="mt-0.5 block text-xs font-black text-indigo-700">{Number(h._jockeyLearnAdj||0)>=0?"+":""}{Number(h._jockeyLearnAdj||0).toFixed(1)}</span></label>
                </div>
                <div className="mt-2 grid grid-cols-3 gap-2 text-[10px]">
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">オッズ</span><input value={h.odds||""} onChange={(e)=>updateHorse(h.id,"odds",e.target.value)} className="w-full bg-transparent font-bold outline-none"/></label>
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">人気</span><input value={h.ninki||""} onChange={(e)=>updateHorse(h.id,"ninki",e.target.value)} className="w-full bg-transparent font-bold outline-none"/></label>
                  <label className="rounded-lg bg-slate-50 p-2"><span className="block text-slate-400">脚質</span><select value={h.runningStyle||""} onChange={(e)=>updateHorse(h.id,"runningStyle",e.target.value)} className="w-full bg-transparent font-bold outline-none">{RUNNING_STYLES.map((x)=><option key={x} value={x}>{x||"未"}</option>)}</select></label>
                </div>
                {COMMENT_TRAINING_TRACKS.includes(track) && <div className="mt-2 rounded-xl border border-orange-200 bg-orange-50 p-3">
                  <div className="flex items-center justify-between gap-2"><div><div className="text-[10px] font-black text-orange-800">🏇 調教評価</div><div className="text-[9px] text-orange-600">予想への反映値をここで確認できます</div></div><div className="text-right"><div className="text-lg font-black text-orange-800">{h._trainingScore!==null&&h._trainingScore!==undefined?Math.round(Number(h._trainingScore)):h.trainingScore||"-"}<span className="text-[9px] ml-0.5">点</span></div><div className="text-[9px] font-bold text-orange-600">補正 {h._trainingAdj==null?'未記録':`${h._trainingAdj>=0?'+':''}${Number(h._trainingAdj).toFixed(1)}`}</div></div></div>
                  <div className="mt-2 grid grid-cols-2 gap-2"><label className="rounded-lg bg-white p-2"><span className="block text-[9px] font-bold text-slate-400">評価</span><select value={h.training||"B"} onChange={(e)=>updateTrainingGrade(h.id,e.target.value)} className="mt-1 w-full bg-transparent font-black text-orange-800 outline-none">{["S","A","B","C","D"].map(x=><option key={x}>{x}</option>)}</select></label><label className="rounded-lg bg-white p-2"><span className="block text-[9px] font-bold text-slate-400">100点評価</span><input inputMode="numeric" value={h.trainingScore??""} onChange={(e)=>updateHorse(h.id,"trainingScore",e.target.value)} className="mt-1 w-full bg-transparent font-black text-orange-800 outline-none" placeholder="未入力"/></label></div>
                  {h.trainingEvidence?.version==='training-reading-v2'&&<div className="mt-2 text-[10px] text-orange-900">追い方：{h.trainingEvidence.effort||'未確認'} ／ 終い1F：{h.trainingEvidence.lastF??'未取得'} ／ 加速：{h.trainingEvidence.acceleration==null?'区間不足':`${h.trainingEvidence.acceleration}秒（正は加速）`}<br/>前走時比：{h.trainingEvidence.previousDelta==null?'比較不可':`${h.trainingEvidence.previousDelta}秒（正は短縮）`}。{h.trainingEvidence.comparisonReason}<br/>追い方単独・本数・厩舎比較は加減点しません。ラップ・前回比の補正は仮設定で効果未検証です。</div>}
                  <label className="mt-2 block text-[10px] text-orange-900">調教記録（後から入力・貼り付け可）<textarea value={h.trainingNote||''} onChange={e=>updateHorse(h.id,'trainingNote',e.target.value)} rows={5} className="mt-1 w-full rounded border bg-white p-2 text-xs" placeholder={'順調\n11/08 コース:川崎 馬場:良 馬なり\n2F 25.0 1F 12.0'}/></label>
                  <button type="button" disabled={!String(h.trainingNote||'').trim()} className="mt-1 rounded border border-orange-300 bg-white px-3 py-2 text-xs font-bold" onClick={()=>setHorses(prev=>parseTrainingText(`${h.umaban} ${h.name} ${String(h.trainingNote||'').split('\n')[0]||'手入力'} →\n${h.trainingNote||''}`,prev).map(x=>x.id===h.id?{...x,trainingNote:h.trainingNote,factorSources:{...(x.factorSources||{}),trainingScore:'manual'}}:x))}>この調教記録を読み取り</button>
                  <p className="mt-1 text-[10px] text-slate-500">入力後に読み取り、発走前に予想を保存してください。1F・2Fなど区間を明記。前走時は「(前回) 日付」で入力します。保存済み成績への後付けはしません。</p>
                </div>}
                <div className="mt-2 flex items-center justify-between rounded-lg bg-emerald-50 px-3 py-2 text-[10px]">
                  <span>同場同距離 <b>{h._recentMeta?.sameCount||0}本</b></span>
                  <span>頭補正 <b>{Number(h._headAdj||0)>=0?"+":""}{Number(h._headAdj||0).toFixed(1)}</b></span>
                  <span>ヒモ補正 <b>{Number(h._himoAdj||0)>=0?"+":""}{Number(h._himoAdj||0).toFixed(1)}</b></span>
                </div>
                <button type="button" onClick={()=>{ if(confirm(`${h.umaban}番 ${h.name || "この馬"} を出走馬から削除しますか？`)) removeHorse(h.id); }} className="mt-3 w-full rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-black text-red-600">出走取消・この馬を削除</button>
              </div>
              )}
            </DeferredDetails>;
          })}
        {horses.length===0&&<div className="rounded-2xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-400">出走馬データがありません。</div>}
      </div>}

      {desktopLayout&&<div className="hidden sm:block scroll-mt-28 mx-3 mt-3 bg-white rounded-2xl shadow-sm border border-gray-200 overflow-x-auto">
        <table className="min-w-full border-collapse">
          <thead>
            <tr className="bg-gray-50">
              <th className={colHeaderCls}>枠/馬番</th>
              <th className={colHeaderCls}>印</th>
              <th className={colHeaderCls}>馬名</th>
              <th className={colHeaderCls}>性齢</th>
              <th className={colHeaderCls}>斤量</th>
              <th className={colHeaderCls}>騎手</th>
              <th className={colHeaderCls}>全体最高</th>
              <th className={colHeaderCls}>5走平均</th>
              <th className={colHeaderCls}>距離</th>
              <th className={colHeaderCls}>コース</th>
              <th className={colHeaderCls}>3走</th>
              <th className={colHeaderCls}>2走</th>
              <th className={colHeaderCls}>前走</th>
              <th className={colHeaderCls}>オッズ</th>
              <th className={colHeaderCls}>人気</th>
              <th className={colHeaderCls}>脚質</th>
              <th className={colHeaderCls}>調教</th>
              <th className={colHeaderCls}>近5走条件</th>
              <th className={colHeaderCls}>騎手補正</th>
              <th className={colHeaderCls}>馬体増減</th>
              <th className={colHeaderCls}>状態</th>
                            <th className={colHeaderCls}>総合指数</th>
              <th className={colHeaderCls}></th>
            </tr>
          </thead>
          <tbody>
            {ranked
              .slice()
              .sort((a, b) => Number(a.umaban || 0) - Number(b.umaban || 0))
              .map((h) => {
                const waku = h.umaban && !Number.isNaN(Number(h.umaban)) ? wakuOf(h.umaban) : null;
                const wc = waku ? WAKU_COLORS[waku] : { bg: "#eee", text: "#999", border: "#ccc" };
                return (
                  <tr key={h.id} className="hover:bg-gray-50">
                    <td className={cellBase}>
                      <div className="flex items-center gap-1 justify-center">
                        <span
                          className="inline-flex items-center justify-center w-6 h-6 rounded-full text-xs font-bold border"
                          style={{ background: wc.bg, color: wc.text, borderColor: wc.border }}
                        >
                          {h.umaban || "-"}
                        </span>
                      </div>
                    </td>
                    <td className={cellBase}>
                      <select
                        value={h.mark || ""}
                        onChange={(e) => updateHorse(h.id, "mark", e.target.value)}
                        className="bg-transparent text-red-600 font-bold text-sm"
                        aria-label={`${h.name || h.umaban}の印`}
                      >
                        <option value="">{h._autoMark || "—"}</option>
                        {["◎","○","▲","△","☆","消"].map((m)=><option key={m} value={m}>{m}</option>)}
                      </select>
                    </td>
                    <td className={`${cellBase} text-left font-bold text-gray-800 w-28`}>
                      <input
                        value={h.name}
                        onChange={(e) => updateHorse(h.id, "name", e.target.value)}
                        className="w-full border-none bg-transparent text-sm font-bold"
                        placeholder="馬名"
                      />
                      {h.comment && <div className="text-[9px] text-gray-400 font-normal leading-tight mt-1 max-w-40" title={h.comment}>{h.comment.slice(0,32)}{h.comment.length>32?"…":""}</div>}
                    </td>
                    <td className={cellBase}>
                      <input value={h.sex} onChange={(e) => updateHorse(h.id, "sex", e.target.value)} className="w-10 text-center border-none bg-transparent" />
                    </td>
                    <td className={cellBase}>
                      <input value={h.weight} onChange={(e) => updateHorse(h.id, "weight", e.target.value)} className="w-10 text-center border-none bg-transparent" />
                    </td>
                    <td className={`${cellBase} w-20`}>
                      <input value={h.jockey} onChange={(e) => updateHorse(h.id, "jockey", e.target.value)} className="w-full text-center border-none bg-transparent" />
                    </td>
                    {["best", "avg5", "dist", "course", "r3", "r2", "r1"].map((f) => (
                      <td key={f} className={`${cellBase} ${cellClass(num(h[f]))}`}>
                        <input
                          value={h[f]}
                          onChange={(e) => updateHorse(h.id, f, e.target.value)}
                          className="w-10 text-center bg-transparent border-none font-bold"
                          placeholder="未"
                        />
                      </td>
                    ))}
                    <td className={cellBase}>
                      <input value={h.odds} onChange={(e) => updateHorse(h.id, "odds", e.target.value)} className="w-12 text-center border-none bg-transparent" placeholder="—" />
                    </td>
                    <td className={cellBase}>
                      <input value={h.ninki} onChange={(e) => updateHorse(h.id, "ninki", e.target.value)} className="w-8 text-center border-none bg-transparent" placeholder="—" />
                    </td>
                    <td className={cellBase}><select value={h.runningStyle || ""} onChange={(e)=>updateHorse(h.id,"runningStyle",e.target.value)} className="bg-transparent text-xs">{RUNNING_STYLES.map(x=><option key={x} value={x}>{x || "未"}</option>)}</select>{h.styleConfidence > 0 && <div className="text-[9px] text-gray-400">自動{h.styleConfidence}%</div>}</td>
                    <td className={cellBase}>{COMMENT_TRAINING_TRACKS.includes(track) ? <div className="min-w-[72px]"><select value={h.training || "B"} onChange={(e)=>updateTrainingGrade(h.id,e.target.value)} className="bg-transparent text-xs font-bold">{["S","A","B","C","D"].map(x=><option key={x}>{x}</option>)}</select><div className="text-[9px] text-orange-600">{h._trainingScore!==null&&h._trainingScore!==undefined?`${Math.round(Number(h._trainingScore))}点`:h.trainingScore?`${h.trainingScore}点`:"未入力"}</div></div> : <span className="text-gray-300">—</span>}</td>
                    <td className={cellBase}><div className="font-bold">{h._recentIndex !== null && h._recentIndex !== undefined ? Number(h._recentIndex).toFixed(1) : "-"}</div><div className="text-[9px] text-gray-400">同場同距離 {h._recentMeta?.sameCount || 0}本 / {h._unknownAbility?"指数未知":nonStarter(h)?h.raceStatus:"採点あり"}{h._recentMeta?.isJraTransfer ? ` / 中央転入${h._recentMeta.transferStageInferred?"推定":""}${h._recentMeta.transferStage}戦目 補正${h._transferAdj>=0?"+":""}${Number(h._transferAdj||0).toFixed(1)}` : ""}</div></td>
                    <td className={cellBase}><div className="font-bold">{h._jockeyLearnAdj ? `${h._jockeyLearnAdj>0?"+":""}${h._jockeyLearnAdj.toFixed(1)}` : "0.0"}</div><div className="text-[9px] text-gray-400">{h._jockeySample || 0}件</div></td>
                    <td className={cellBase}><input value={h.bodyChange ?? ""} onChange={(e)=>updateHorse(h.id,"bodyChange",e.target.value)} className="w-10 text-center border-none bg-transparent" /></td>
                    <td className={cellBase}><input value={h.condition ?? ""} onChange={(e)=>updateHorse(h.id,"condition",e.target.value)} className="w-10 text-center border-none bg-transparent" placeholder="未" /></td>
                    
                    <td className={`${cellBase} font-black text-base ${h._rank === 1 ? "text-red-600" : h._rank === 2 ? "text-blue-600" : "text-gray-700"}`}>
                      {h._finalScore !== null ? h._finalScore.toFixed(1) : "-"}
                    </td>
                    <td className={cellBase}>
                      <button onClick={() => removeHorse(h.id)} className="text-gray-300 hover:text-red-500 text-xs">✕</button>
                    </td>
                  </tr>
                );
              })}
            {horses.length === 0 && (
              <tr>
                <td colSpan={resultEntryMode ? 30 : 29} className="text-center text-sm text-gray-400 py-8">
                  出走馬データがありません。「一括貼り付け」または「＋1頭追加」で入力してください。
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>}

      <div className="mx-3 mt-2 text-xs text-gray-400 leading-relaxed">
        <div>※未取得項目は未知として扱います。馬体重・増減は採点対象外です。</div>
        {track==='大井'&&[1200,1600].includes(Number(distance))?'大井専用v2：近走指数中心の専用点（13頭以上は近走中央値を15%混合）に調教・コメントと市場50:50混合、精度補正を重ねます。オッズ未完備では市場混合なし。':'本予想の順位は、基礎点と近走指数の平均（ブレンド）に市場50:50混合と精度補正を重ねて決めます。13頭以上では印を8頭まで広げます（点数は増えます）。'}
        「未」は未知です。最高指数で適性を埋めず、使える実測指数だけで配分します。解析後は「レースを保存」、レース終了後は「保存済みレース」から結果を入力します。

      <details open={analysisOpen} onToggle={e=>setAnalysisOpen(e.currentTarget.open)} className="mx-3 mt-3 overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-black text-slate-800">⚙️ 詳細設定・学習分析 <span className="ml-2 text-[10px] font-normal text-slate-400">必要な時だけ開く</span></summary>
        {analysisOpen && <div className="border-t border-slate-100 pb-3">
      {/* タイム指数ウェイト設定 */}
      <div className="bg-white mx-3 mt-3 rounded-lg shadow-sm border border-gray-200 p-3">
        <div className="text-xs font-bold text-gray-500 mb-2">基本指数ウェイト（自動学習対象外 / 合計 {wSum}）</div>{track==='大井'&&[1200,1600].includes(Number(distance))&&<p className="mb-2 text-xs text-blue-900">このレースは大井専用配分です。以下のウェイトは専用計算には使いません（市場混合・調教・コメント・精度補正は使います）。</p>}
        {[
          ["best", "全体最高"],
          ["avg5", "5走平均"],
          ["dist", "距離指数"],
          ["course", "コース指数"],
        ].map(([key, label]) => (
          <div key={key} className="flex items-center gap-2 mb-1">
            <span className="text-xs w-16 text-gray-600">{label}</span>
            <input type="range" min="0" max="100" value={weights[key]} onChange={(e) => setW(key, e.target.value)} className="flex-1" />
            <span className="text-xs w-8 text-right font-mono">{weights[key]}</span>
          </div>
        ))}
      </div>

      <div className="bg-white mx-3 mt-3 rounded-lg shadow-sm border border-gray-200 p-3">
        <label className="flex items-center gap-2 text-xs font-bold text-gray-600">
          <input type="checkbox" checked={learningOn} onChange={(e) => setLearningOn(e.target.checked)} />
          結果学習を予想へ反映（処理済み {historyCount}レース）
        </label>
        <div className="text-[11px] text-gray-400 mt-1">解析後は「レースを保存」。レース終了後は「3-11-5」のように1〜3着の馬番だけ入力すると、自動回顧と学習を行います。</div>
      </div>

      <AuditPanel records={savedRaces} currentId={activeSavedRaceId} onCommit={async(next)=>{
        if(automaticSave.current)await automaticSave.current;
        if(committing.current||!storageReady)throw new Error('保存処理中です。少し待って再試行してください');
        committing.current=true;try{const replay=replayLearning(next);const history=[...learningHistory,{at:new Date().toISOString(),kind:'audit-update-replay',count:replay.count,values:replay.learned}];await persist(next,{learned:replay.learned,historyCount:replay.count,learningHistory:history});setSavedRaces(next);setLearned(replay.learned);setHistoryCount(replay.count);setLearningHistory(history);}finally{committing.current=false;}
      }} />

      <div className="mx-3 mt-3 rounded-xl border border-violet-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-2"><div><div className="font-black text-violet-900">🧠 補助項目の学習（基本指数の配分は固定）</div><div className="text-[10px] text-gray-500">結果ごとに有効な実測項目で再計算。OFF時は結果由来の補正を予想へ反映しません。</div></div><div className="text-sm font-black text-violet-700">{historyCount}レース処理済み</div></div>
        <div className="mt-2 grid grid-cols-3 gap-2 text-center text-xs"><div className="rounded bg-violet-50 p-2"><div className="text-gray-500">◎勝率</div><div className="font-black">{learningSummary.total ? Math.round(learningSummary.topWin/learningSummary.total*100) : 0}% <span className="text-[9px] text-gray-400">({learningSummary.topWin}/{learningSummary.total})</span></div></div><div className="rounded bg-violet-50 p-2"><div className="text-gray-500">◎複勝率</div><div className="font-black">{learningSummary.total ? Math.round(learningSummary.topPlace/learningSummary.total*100) : 0}% <span className="text-[9px] text-gray-400">({learningSummary.topPlace}/{learningSummary.total})</span></div></div><div className="rounded bg-violet-50 p-2"><div className="text-gray-500">印の3着内捕捉率</div><div className="font-black">{learningSummary.totalTop3 ? Math.round(learningSummary.markedTop3/learningSummary.totalTop3*100) : 0}% <span className="text-[9px] text-gray-400">({learningSummary.markedTop3}/{learningSummary.totalTop3})</span></div></div></div>
        <div className="mt-2 text-xs text-slate-600">旧v11 A/B（発走時刻未監査・上位4頭のみ）：{abVerification.count}件　A 4頭全捕捉 {abVerification.a}件 / B {abVerification.b}件（過去の近似検証は含みません）。結果整合性の確認が必要：{savedRaces.filter(r=>r.status==='completed' && resultIssues(r).length).length}件</div>
        <div className="mt-2 flex flex-wrap items-center gap-2"><button onClick={relearnAllCompleted} className="rounded bg-violet-700 px-3 py-1.5 text-[10px] font-black text-white">既存結果から全再学習</button><span className="text-[10px] text-gray-500">1〜3着で再計算し、不整合を除き、固定予測または過去保存値から再計算します。</span></div>
        {learningHistory.length>0 && <div className="mt-2 rounded bg-violet-50 p-2 text-[10px] text-violet-900"><div className="font-black">{latestLearning(learningHistory)?.values?'直近の再学習倍率':'直近の学習差分'}</div><div className="mt-1">{Object.entries(latestLearning(learningHistory)?.values||latestLearning(learningHistory)?.changes||{}).map(([k,v]:any)=>`${k} ${latestLearning(learningHistory)?.values?"":v>0?"+":""}${Number(v).toFixed(3)}`).join(" / ") || "変更なし"}</div></div>}
        <div className="mt-2 flex flex-wrap gap-1 text-[10px] text-gray-600">{Object.entries(learned).filter(([k])=>ACTIVE_FACTORS.includes(k)).map(([k,v])=><span key={k} className="rounded bg-gray-100 px-2 py-1">{k}: {Number(v).toFixed(2)}</span>)}</div>
        <div className="mt-2 rounded border border-indigo-200 bg-indigo-50 p-2 text-[10px] text-indigo-950">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-black">会場×距離専用学習：{track} {distance || "-"}m</span>
            <span className="font-bold">{currentCourseLearning.n}R / 専用反映 {Math.round(currentCourseLearning.strength*100)}%</span>
          </div>
          <div className="mt-1 text-indigo-700">少数例は専用値を使いません。10〜29Rは10%、30〜59Rは25%、60〜119Rは40%、120R以上も最大60%で全体へ縮小します。</div>
          <div className="mt-2 flex flex-wrap gap-1">{Object.entries(currentCourseLearning.effective).map(([k,v]:any)=><span key={k} className="rounded bg-white px-2 py-1">{k}: {Number(v).toFixed(2)}</span>)}</div>
        </div>
      </div>

      <div className="mx-3 mt-3 grid gap-3 md:grid-cols-2">
        <div className="rounded-xl border border-sky-200 bg-white p-3 shadow-sm">
          <div className="flex items-center justify-between"><div className="font-black text-sky-900">🛡️ 予想の検証状況</div><div className="text-xl font-black text-sky-700">{confidence.grade}</div></div>
          <details className="mt-2 text-xs"><summary>入力項目の充足状況（予想の信頼度ではありません）</summary><p>{confidence.score}/100。距離・転入・休養などの比較条件は別途確認してください。</p></details>
          <div className="mt-2 text-[11px] text-gray-600">{confidence.reasons.join("・")}</div>
          <p className="mt-2 text-xs font-bold text-amber-900">点差の大きさは、勝つ確率や利益を保証しません。</p>
          {inputWarnings(ranked,track).length>0&&<p role="status" className="mt-2 rounded bg-amber-100 p-2 text-xs text-amber-950">未確認の入力：{inputWarnings(ranked,track).join(' / ')}。入力充足点とは別に確認してください。</p>}
        </div>
        <div className="rounded-xl border border-emerald-200 bg-white p-3 shadow-sm">
          <div className="font-black text-emerald-900">入力項目の確認</div>
          <div className="mt-1 text-xs">指数入力 {dataQuality.core}/{dataQuality.total}頭・近走3走以上 {dataQuality.multiple}/{dataQuality.total}頭</div><div className="mt-1 text-[10px] text-gray-500">{dataQuality.issues.length?dataQuality.issues.join("・"):"入力された項目を確認済み"}</div>
          <p className="mt-2 text-xs">項目が埋まっていても、今回と条件が違う実績は比較材料として不確かです。</p>
        </div>
      </div>

      <OiModelPanel horses={ranked} meta={{track,distance}} locked={!!displayedLock}/>
      <VenueModelPanel horses={ranked} meta={{track,distance}} locked={!!displayedLock}/>
      <TrainingEvidencePanel horses={ranked} model={displayedLock?.models?.Training||(!displayedLock?modelRanked.Training:null)} locked={!!displayedLock} />
      <ConditionEvidencePanel horses={ranked} meta={{track,distance,surface,raceDate,scheduledStart}} models={displayedLock?.models||modelRanked} locked={!!displayedLock}/>
      <CombinedReferencePanel probabilities={combinedProbabilities} locked={!!displayedLock} shobu={shobuAssessment}/>
      <div className="mx-3 mt-3 rounded-xl border border-indigo-200 bg-white p-3 shadow-sm">
        <div className="flex flex-wrap gap-2 border-b pb-2">
          <button onClick={()=>setAnalysisTab("review")} className={`rounded px-3 py-1.5 text-xs font-black ${analysisTab==='review'?'bg-indigo-700 text-white':'bg-gray-100'}`}>AI自動回顧</button>
          <button onClick={()=>{setWorkspaceView("performance");window.scrollTo({top:0,behavior:"smooth"});}} className={`rounded px-3 py-1.5 text-xs font-black ${analysisTab==='conditions'?'bg-indigo-700 text-white':'bg-gray-100'}`}>条件別成績</button>
          <button onClick={()=>setAnalysisTab("backtest")} className={`rounded px-3 py-1.5 text-xs font-black ${analysisTab==='backtest'?'bg-indigo-700 text-white':'bg-gray-100'}`}>バックテスト</button>
        </div>
        {analysisTab==='review' && <div className="mt-3 text-xs text-gray-700">結果保存時に自動回顧を生成します。保存済みレースの「AI回顧」から、見逃した好走馬・過大評価した本命・改善候補を確認できます。</div>}
        {analysisTab==='conditions' && <div className="mt-3 space-y-2">{conditionStats.length?conditionStats.slice(0,8).map(s=><div key={s.key} className="flex justify-between rounded bg-gray-50 p-2 text-xs"><span className="font-bold">{s.key}</span><span>{s.races}R / ◎勝{Math.round(s.wins/s.races*100)}% / 複{Math.round(s.places/s.races*100)}%</span></div>):<div className="text-xs text-gray-400">結果データがまだありません</div>}</div>}
        {analysisTab==='backtest' && <div className="mt-3 grid grid-cols-2 gap-2 text-center text-xs sm:grid-cols-4"><div className="rounded bg-indigo-50 p-3"><div>対象</div><b>{backtest.races}R</b></div><div className="rounded bg-indigo-50 p-3"><div>◎勝率</div><b>{backtest.races?Math.round(backtest.win/backtest.races*100):0}%</b></div><div className="rounded bg-indigo-50 p-3"><div>◎複勝率</div><b>{backtest.races?Math.round(backtest.place/backtest.races*100):0}%</b></div><div className="rounded bg-indigo-50 p-3"><div>印の3着内捕捉</div><b>{backtest.races?Math.round(backtest.top3Capture/(backtest.races*3)*100):0}%</b></div></div>}
      </div>

        </div>}
      </details>

      {resultEntryMode && (
        <div id="result-entry-panel" className="mx-3 mt-3 scroll-mt-3 rounded-xl border-2 border-amber-400 bg-amber-50 p-3 shadow-sm">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="font-black text-amber-900">🏁 レース後結果入力</div>
              <div className="mt-1 text-[11px] text-amber-700">1着 → 2着 → 3着の馬番をまとめて入力してください。</div>
            </div>
            <button onClick={() => setResultEntryMode(false)} className="shrink-0 rounded border border-amber-300 bg-white px-2 py-1 text-[10px] font-bold text-amber-800">閉じる</button>
          </div>
          <div className="mt-3 rounded-xl border border-amber-200 bg-white p-3">
            <label className="block text-xs font-black text-gray-700">1着-2着-3着</label>
            <input
              value={resultOrderInput}
              onChange={(e)=>setResultOrderInput(e.target.value.replace(/[→＞>]/g,"-").replace(/[、,\s]+/g,"-"))}
              inputMode="text"
              placeholder="例: 3-11-5"
              className="mt-2 w-full rounded-xl border-2 border-amber-300 bg-amber-50 px-4 py-3 text-center text-2xl font-black tracking-widest text-amber-950 outline-none focus:border-amber-500"
              aria-label="1着2着3着の馬番"
            />
            <div className="mt-2 text-[10px] text-gray-500">「3-11-5」「3 11 5」「3,11,5」「3→11→5」のどれでもOK。4着以下・出走状態・払戻は「データ確認・固定モデル比較」から追加できます。</div>
            {parseResultOrder(resultOrderInput).ok && <div className="mt-3 grid grid-cols-3 gap-2 text-center text-xs">
              {parseResultOrder(resultOrderInput).order.map((u,i)=>{const h=ranked.find((x:any)=>Number(x.umaban)===u); return <div key={u} className="rounded-lg bg-amber-100 p-2"><div className="font-black text-amber-900">{i+1}着</div><div className="mt-1 font-bold">{u} {h?.name||""}</div></div>})}
            </div>}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <button onClick={saveResultAndLearn} className="rounded-lg bg-purple-700 px-4 py-2.5 text-sm font-black text-white shadow-sm">結果保存・学習</button>
            <button onClick={() => setResultOrderInput("")} className="rounded-lg border border-gray-300 bg-white px-3 py-2 text-xs font-bold text-gray-600">入力をクリア</button>
          </div>
        </div>
      )}

      {horseDbOpen && (
        <div id="horse-db-section" className="scroll-mt-28 mx-3 mt-3 rounded-2xl border border-violet-200 bg-white p-3 shadow-sm">
          <div className="flex items-start justify-between gap-2">
            <div><div className="font-black text-violet-950">🐎 馬データベース</div><div className="mt-0.5 text-[10px] text-slate-500">保存済み{savedRaces.length}Rから自動集計・{horseDatabase.length}頭。新しいレースを保存すると自動更新。</div></div>
            <button onClick={()=>setHorseDbOpen(false)} className="text-xs text-slate-400">閉じる</button>
          </div>
          {!selectedHorseDb ? <>
            <div className="mt-3 flex gap-2">
              <input value={horseDbQuery} onChange={e=>{setHorseDbQuery(e.target.value);setHorseDbPage(0);}} placeholder="馬名で検索" className="min-w-0 flex-1 rounded-xl border border-slate-300 px-3 py-2 text-sm outline-none focus:border-violet-500" />
              <button onClick={exportAllHorseCards} className="shrink-0 rounded-xl border border-violet-200 bg-violet-50 px-3 py-2 text-[11px] font-black text-violet-700">全頭JSON保存</button>
            </div>
            <div className="mt-2 flex items-center justify-between gap-2 text-xs"><button disabled={!horseDbWindow.page} onClick={()=>setHorseDbPage(horseDbWindow.page-1)}>前へ</button><span>検索結果 {matchingHorseDb.length}頭・{horseDbWindow.pages?horseDbWindow.page+1:0}/{horseDbWindow.pages}ページ（50頭ずつ）</span><button disabled={horseDbWindow.page+1>=horseDbWindow.pages} onClick={()=>setHorseDbPage(horseDbWindow.page+1)}>次へ</button></div>
            <div className="mt-3 max-h-[65vh] space-y-2 overflow-y-auto pr-1">
              {horseDbWindow.rows.map((d:any)=><button key={d.key} onClick={()=>setHorseDbSelected(d.key)} className="w-full rounded-xl border border-slate-200 p-3 text-left active:bg-violet-50">
                <div className="flex items-center justify-between gap-2"><span className="truncate text-sm font-black text-slate-900">{d.name}</span><span className="shrink-0 rounded-full bg-violet-100 px-2 py-1 text-[10px] font-black text-violet-700">保存 {d.starts}R</span></div>
                <div className="mt-1 text-[10px] text-slate-500">結果済 {d.completed}R　1着 {d.wins} / 2着 {d.seconds} / 3着 {d.thirds}　複勝率 {d.completed?`${(d.top3/d.completed*100).toFixed(1)}%`:"-"}</div>
              </button>)}
            </div>
          </> : <>
            <div className="mt-3 flex items-center justify-between gap-2"><button onClick={()=>setHorseDbSelected("")} className="rounded-lg border border-slate-200 px-3 py-2 text-[11px] font-bold text-slate-600">← 一覧</button><button onClick={()=>exportHorseCard(selectedHorseDb)} className="rounded-lg bg-violet-700 px-3 py-2 text-[11px] font-black text-white">この馬をJSON保存</button></div>
            <div className="mt-3 rounded-2xl bg-violet-50 p-4">
              <div className="text-xl font-black text-violet-950">{selectedHorseDb.name}</div>
              <div className="mt-1 text-xs text-violet-700">保存履歴 {selectedHorseDb.starts}R / 結果済 {selectedHorseDb.completed}R</div>
              <div className="mt-3 grid grid-cols-4 gap-2 text-center"><div><div className="text-lg font-black">{selectedHorseDb.wins}</div><div className="text-[9px] text-slate-500">1着</div></div><div><div className="text-lg font-black">{selectedHorseDb.seconds}</div><div className="text-[9px] text-slate-500">2着</div></div><div><div className="text-lg font-black">{selectedHorseDb.thirds}</div><div className="text-[9px] text-slate-500">3着</div></div><div><div className="text-lg font-black">{selectedHorseDb.completed?`${(selectedHorseDb.top3/selectedHorseDb.completed*100).toFixed(0)}%`:"-"}</div><div className="text-[9px] text-slate-500">複勝率</div></div></div>
            </div>
            <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-3">
              {[['会場',selectedHorseDb.tracks],['会場×距離',selectedHorseDb.distances],['騎手',selectedHorseDb.jockeys]].map(([label,obj]:any)=><div key={label} className="rounded-xl border border-slate-200 p-3"><div className="text-[11px] font-black text-slate-700">{label}</div><div className="mt-1 space-y-1 text-[10px] text-slate-500">{Object.entries(obj).sort((a:any,b:any)=>b[1]-a[1]).slice(0,8).map(([k,v]:any)=><div key={k} className="flex justify-between gap-2"><span>{k}</span><b>{v}R</b></div>)}</div></div>)}
            </div>
            <div className="mt-3"><div className="text-xs font-black text-slate-800">保存レース履歴</div><div className="mt-2 space-y-2">{selectedHorseDb.records.map((r:any,i:number)=><div key={`${r.raceId}-${i}`} className="rounded-xl border border-slate-200 p-3"><div className="flex items-center justify-between gap-2"><b className="text-xs">{r.track}{r.raceNo}R {r.distance}m</b><span className={`rounded px-2 py-0.5 text-[10px] font-black ${r.finish===1?'bg-rose-100 text-rose-700':r.finish===2?'bg-blue-100 text-blue-700':r.finish===3?'bg-amber-100 text-amber-700':'bg-slate-100 text-slate-500'}`}>{typeof r.finish==='number'?`${r.finish}着`:r.finish}</span></div><div className="mt-1 text-[10px] text-slate-500">{r.savedAt?new Date(r.savedAt).toLocaleDateString('ja-JP'):''}　AI {r.mark||'—'}　総合 {r.predictedScore!==null?r.predictedScore.toFixed(1):'-'}　{r.ninki||'-'}人気 / {r.odds||'-'}倍</div><div className="mt-1 text-[10px] text-slate-400">騎手 {r.jockey||'-'}　脚質 {r.runningStyle||'-'}　近5走 {r.recentIndex!==null?r.recentIndex.toFixed(1):'-'}　馬場 {r.going||'-'}　展開 {r.paceType||'-'}</div></div>)}</div></div>
            <div className="mt-3 rounded-xl bg-amber-50 p-3 text-[10px] leading-relaxed text-amber-800">旧結果の空欄は3着内登録なしです。全着順・取消・除外・中止はデータ確認画面で追加でき、保存済みの着順と状態を表示します。</div>
          </>}
        </div>
      )}

      {savedRacesOpen && (
        <div id="saved-section" className="mx-3 mt-2 rounded-lg border border-slate-200 bg-white p-3 shadow-sm">
          <div className="mb-2 flex items-center justify-between">
            <div>
              <div className="font-black text-slate-800">保存済みレース</div>
              <div className="text-[10px] text-slate-500">予想を保存し、レース終了後に「結果を入力」から呼び出します。</div>
            </div>
            <button onClick={() => setSavedRacesOpen(false)} className="text-xs text-slate-400">閉じる</button>
          </div>
          <Suspense fallback={null}><HistoryDetailPanel records={savedRaces} onApply={applyHistoryDetails}/></Suspense>
          {savedRaces.length>50&&<div className="mb-2 flex items-center justify-between text-xs"><button disabled={savedPage===0} onClick={()=>setSavedPage(p=>Math.max(0,p-1))}>前へ</button><span>{Math.min(savedPage,Math.max(0,Math.ceil(savedRaces.length/50)-1))+1} / {Math.ceil(savedRaces.length/50)}ページ（各50件）</span><button disabled={(savedPage+1)*50>=savedRaces.length} onClick={()=>setSavedPage(p=>p+1)}>次へ</button></div>}
          {savedRaces.length === 0 ? (
            <div className="rounded bg-slate-50 p-4 text-center text-xs text-slate-400">保存済みレースはありません。</div>
          ) : (
            <div className="space-y-2">
              {savedRaces.slice(Math.min(savedPage,Math.max(0,Math.ceil(savedRaces.length/50)-1))*50,(Math.min(savedPage,Math.max(0,Math.ceil(savedRaces.length/50)-1))+1)*50).map((race) => (
                <div key={race.id} className="rounded-lg border border-slate-200 p-3">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-slate-800">{`${race.track || ""}${String(race.raceNo || race.raceName || "1").match(/(?:^|\D)(1[0-2]|[1-9])(?:R)?(?:\D|$)/)?.[1] || "1"}R ${race.distance || ""}m`.trim()}{(()=>{const s=race.predictionLock?shobuFromLock(race.predictionLock):null;return s?.status==='shobu'?<span className="ml-2 rounded bg-orange-100 px-1.5 py-0.5 text-[10px] font-black text-orange-900" title={`◎${s.headUmaban}番 Combined勝率${s.headProbability!==null?(s.headProbability*100).toFixed(1):'-'}%・ごま軸${s.gomaAxis}番と一致（表示のみ・検証中）`}>🔥勝負レース</span>:null;})()}</div>
                      <div className="mt-0.5 text-[10px] text-slate-500">{race.track}・{race.distance || ""}m・{race.going}／{race.horses?.length || 0}頭</div>
                      <div className="mt-1 text-[10px] text-slate-400">保存: {race.savedAt ? new Date(race.savedAt).toLocaleString("ja-JP") : "-"}</div>
                    </div>
                    <span className={`shrink-0 rounded px-2 py-1 text-[10px] font-bold ${race.status === "completed" ? "bg-green-100 text-green-700" : "bg-amber-100 text-amber-700"}`}>{race.status === "completed" ? "結果入力済み" : "結果待ち"}・{race.predictionLock ? '予測固定' : '旧保存'}</span>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button onClick={() => loadSavedRace(race, false)} className="rounded bg-slate-100 px-3 py-1.5 text-[11px] font-bold text-slate-700">予想を見る</button>
                    <button onClick={() => loadSavedRace(race, true)} className="rounded bg-purple-700 px-3 py-1.5 text-[11px] font-bold text-white">{race.status === "completed" ? "結果を修正" : "結果を入力"}</button>
                    {race.status === "completed" && <button onClick={()=>setReviewRaceId(reviewRaceId===race.id?null:race.id)} className="rounded bg-indigo-700 px-3 py-1.5 text-[11px] font-bold text-white">AI回顧</button>}
                    <button onClick={() => deleteSavedRace(race.id)} className="rounded border border-red-200 px-3 py-1.5 text-[11px] font-bold text-red-500">保護中</button>
                  </div>
                  {!!race.predictionRevisions?.length&&<details className="mt-2 rounded border p-2 text-xs"><summary>変更前の固定予想 {race.predictionRevisions.length}件</summary>{race.predictionRevisions.map((rev:any,i:number)=><div key={i} className="mt-2 border-t pt-2"><div>{new Date(rev.predictionLock.lockedAt).toLocaleString('ja-JP',{timeZone:'Asia/Tokyo'})} 固定／{rev.reason}</div><div>{[...rev.predictionLock.horses].filter(h=>num(h._rank)!==null).sort((a,b)=>a._rank-b._rank).slice(0,5).map(h=>`${h._rank}位 ${h.umaban}番 ${h.name}`).join(' / ')}</div></div>)}</details>}
                  {reviewRaceId===race.id && (()=>{const rv=race.review||buildReview(race); return rv?<div className="mt-3 rounded-lg border border-indigo-100 bg-indigo-50 p-3"><div className="font-black text-indigo-900">AI回顧 評価 {rv.grade}</div><div className="mt-1 text-xs">実着順: {rv.actual.map((h:any)=>`${h.finish}着 ${h.umaban} ${h.name}`).join(" / ")}</div><div className="mt-2 space-y-1 text-[11px] text-indigo-900">{rv.notes.map((n:string,i:number)=><div key={i}>・{n}</div>)}</div></div>:<div className="mt-2 text-xs text-gray-400">回顧に必要な着順が不足しています</div>})()}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {importOpen && (
        <div className="bg-white mx-3 mt-2 rounded-lg shadow-sm border border-gray-200 p-3">
          <div className="text-xs text-gray-500 mb-1">
            列順: 馬番,予想印,馬名,全体,スタート,追走,上がり,5走平均,距離,コース,3走,2走,前走,性齢,斤量,騎手。
            地方競馬のタイム指数画面のコピーをそのまま貼り付けてOK（改行が崩れても「牡4」等の性齢を目印に自動補正します。前後に余計な文章が混ざっても大丈夫です）
          </div>
          <textarea
            value={bulkText}
            onChange={(e) => setBulkText(e.target.value)}
            rows={6}
            className="w-full border border-gray-300 rounded p-2 text-xs font-mono"
            placeholder="1	--	ボーンディスウェイ	101	97	96	107	97	109	102	89	96	100	牡7	56.0	丸山元気"
          />
          <div className="flex gap-2 mt-2">
            <button onClick={runBulkImport} className="bg-green-600 text-white text-xs font-bold px-3 py-2 rounded">取り込む</button>
            <button onClick={() => setImportOpen(false)} className="text-xs text-gray-500 px-3 py-2">閉じる</button>
          </div>
        </div>
      )}

      {exportText && (
        <div className="bg-white mx-3 mt-2 rounded-lg shadow-sm border border-gray-200 p-3">
          <textarea value={exportText} onChange={(e) => setExportText(e.target.value)} rows={6} className="w-full border border-gray-300 rounded p-2 text-xs font-mono" />
          <div className="flex gap-2 mt-2">
            <button onClick={copyExport} className="bg-blue-700 text-white text-xs font-bold px-3 py-2 rounded">コピー</button>
            <button onClick={doImportJson} className="bg-green-600 text-white text-xs font-bold px-3 py-2 rounded">このJSONを読み込む</button>
            <button onClick={() => setExportText("")} className="text-xs text-gray-500 px-3 py-2">閉じる</button>
          </div>
        </div>
      )}

      </div>
      </section>
      </fieldset>
      <footer className="workspace-footer"><PixelHorse size={24}/><span>NAR NOTE</span><p>予想と結果を記録して、自分の得意を知る。</p><a href="?rescue=1" style={{fontSize:11,opacity:.6}}>保存データの救出</a><button onClick={()=>window.scrollTo({top:0,behavior:"smooth"})}>先頭へ ↑</button></footer>
      {batchTask&&<div role="status" className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"><div className="rounded-xl bg-white p-5 text-sm"><p>一括予想・保存中 {Math.min(batchTask.index+1,batchTask.drafts.length)} / {batchTask.drafts.length}</p>{batchFlushing?<p className="mt-2 font-bold">計算済みレースを保存領域へ書き込んでいます。画面を閉じずにお待ちください。</p>:<p className="mt-2">1レースずつ記録しています。完了まで画面を開いたままにしてください。</p>}<button onClick={()=>{batchCancel.current=true;}} className="mt-3 rounded border px-4 py-2">現在の保存後に中止</button></div></div>}
    </div>
  );
}
