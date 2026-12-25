import { DrawingUtils, type HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";
import { drawHands, syncCanvas, drawProcess } from "./draw";
import { classifyHand } from "./gesture";
import { loadTrainedClassifier, predictTrainedGesture, type TrainedModel } from "./classifier";
import { dist } from "./geometry";
import {
  createRoundState,
  resetScores,
  startRound,
  tickRound,
  type RoundState,
} from "./game";
import { LabelStabilizer } from "./stabilizer";
import "./style.css";
import {
  FINGER_NAMES,
  FINGER_NAME_TEXT,
  FINGER_STATE_TEXT,
  LABEL_TEXT,
  OUTCOME_TEXT,
  type FingerReport,
  type GestureLabel,
} from "./types";
import { cameraErrorMessage, closeCamera, loadHandLandmarker, openCamera } from "./vision";

const video = required<HTMLVideoElement>("#video");
const snapshot = required<HTMLCanvasElement>("#snapshot");
const snapshotTag = required<HTMLElement>("#snapshot-tag");
const overlay = required<HTMLCanvasElement>("#overlay");
const stageEmpty = required<HTMLElement>("#stage-empty");
const stageBanner = required<HTMLElement>("#stage-banner");
const gesture = required<HTMLElement>("#gesture");
const handHint = required<HTMLElement>("#hand-hint");
const fingers = required<HTMLElement>("#fingers");
const battle = required<HTMLElement>("#battle");
const phaseLabel = required<HTMLElement>("#phase-label");
const outcome = required<HTMLElement>("#outcome");
const cpuMove = required<HTMLElement>("#cpu-move");
const cpuSymbol = required<HTMLElement>("#cpu-symbol");
const computer = required<HTMLElement>("#computer");
const versus = required<HTMLElement>("#versus");
const process = required<HTMLElement>("#process");
const processFingers = required<HTMLElement>("#process-fingers");
const cropPreview = required<HTMLCanvasElement>("#crop-preview");
const skeletonPreview = required<HTMLCanvasElement>("#skeleton-preview");
const continueButton = required<HTMLButtonElement>("#continue");
const app = required<HTMLElement>(".app");
const modeTitle = required<HTMLElement>("#mode-title");
const playerTag = required<HTMLElement>("#player-tag");
const scoreWin = required<HTMLElement>("#score-win");
const scoreLose = required<HTMLElement>("#score-lose");
const scoreTie = required<HTMLElement>("#score-tie");
const cameraButton = required<HTMLButtonElement>("#camera");
const landmarkButton = required<HTMLButtonElement>("#landmarks");
const startButton = required<HTMLButtonElement>("#start");
const resetButton = required<HTMLButtonElement>("#reset");
const modeShow = required<HTMLButtonElement>("#mode-show");
const modePlay = required<HTMLButtonElement>("#mode-play");
const modelStatus = required<HTMLElement>("#model-status");
const errorBox = required<HTMLElement>("#error");
const debugText = required<HTMLElement>("#debug-text");

const overlayContext = overlay.getContext("2d");
if (!overlayContext) throw new Error("无法创建画布。");
const overlayCtx: CanvasRenderingContext2D = overlayContext;
const drawing = new DrawingUtils(overlayCtx);

let mode: "show" | "play" = "show";
let showLandmarks = true;
let landmarker: HandLandmarker | null = null;
let gestureModel: TrainedModel | null = null;
let stream: MediaStream | null = null;
let cameraOn = false;
let cameraToken = 0;
let loopId = 0;
let raf = 0;
let lastInfer = 0;
let lastTimestamp = 0;
let inferMs = 0;
let classifyMs = 0;
let rawLabel: GestureLabel = "none";
let stableLabel: GestureLabel = "none";
let fingerReport: FingerReport | null = null;
let handCount = 0;
let frozen = false;
let round: RoundState = createRoundState();
const stabilizer = new LabelStabilizer();

for (const name of FINGER_NAMES) {
  const item = document.createElement("li");
  item.dataset.finger = name;
  item.innerHTML = `<span>${FINGER_NAME_TEXT[name]}</span><strong>—</strong>`;
  fingers.append(item);
  processFingers.append(item.cloneNode(true));
}

cameraButton.addEventListener("click", () => {
  if (cameraOn) stopCamera("摄像头已关闭。");
  else void startCamera();
});

landmarkButton.addEventListener("click", () => {
  showLandmarks = !showLandmarks;
  landmarkButton.setAttribute("aria-pressed", String(showLandmarks));
  overlay.hidden = !showLandmarks;
});

modeShow.addEventListener("click", () => setMode("show"));
modePlay.addEventListener("click", () => setMode("play"));

function beginRound(): void {
  if (!cameraOn || !landmarker || round.locked || mode !== "play") return;
  releaseSnapshot();
  stabilizer.reset();
  round = startRound(round, performance.now(), Math.random);
  render();
}
startButton.addEventListener("click", beginRound);
continueButton.addEventListener("click", beginRound);

resetButton.addEventListener("click", () => {
  round = resetScores(round);
  render();
});

window.addEventListener("pagehide", shutdown);

void boot();
render();

async function boot(): Promise<void> {
  try {
    landmarker = await loadHandLandmarker(2, (message, ratio) => {
      const percent = ratio === null ? "" : ` ${Math.round(ratio * 100)}%`;
      modelStatus.textContent = `${message}${percent}`;
    });
    try {
      gestureModel = await loadTrainedClassifier();
      if (gestureModel.kind !== "mlp") throw new Error("Expected MLP classifier");
      modelStatus.textContent = "识别引擎已就绪（MLP）。点击“启动摄像头”开始。";
    } catch (error) {
      gestureModel = null;
      console.warn("MLP 模型加载失败，使用原几何规则。", error);
      modelStatus.textContent = "MLP 加载失败，已启用原规则识别。";
    }
  } catch (error) {
    console.error(error);
    modelStatus.textContent = "识别引擎加载失败。";
    setError(error instanceof Error ? error.message : "手部模型加载失败。");
  }
  render();
}

async function startCamera(): Promise<void> {
  if (cameraOn || !landmarker) return;
  const token = ++cameraToken;
  clearError();
  cameraButton.disabled = true;
  try {
    stream = await openCamera(video);
    if (token !== cameraToken) {
      closeCamera(video, stream);
      stream = null;
      return;
    }
    cameraOn = true;
    modelStatus.textContent = gestureModel ? "识别引擎运行中 · MLP" : "识别引擎运行中 · 几何规则";
    stabilizer.reset();
    stageEmpty.hidden = true;
    const active = ++loopId;
    const loop = (now: number) => {
      if (active !== loopId) return;
      if (round.phase === "countdown" || round.phase === "capture") {
        round = tickRound(round, now, null);
        if (round.phase === "result" && !frozen) {
          rawLabel = stableLabel = "none";
          fingerReport = null;
          handCount = 0;
        }
      }
      infer(now);
      if (active !== loopId) return;
      render();
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  } catch (error) {
    console.error(error);
    closeCamera(video, stream);
    stream = null;
    cameraOn = false;
    setError(cameraErrorMessage(error));
  } finally {
    cameraButton.disabled = false;
    render();
  }
}

function stopCamera(message: string): void {
  cameraToken += 1;
  loopId += 1;
  cancelAnimationFrame(raf);
  closeCamera(video, stream);
  stream = null;
  cameraOn = false;
  stageEmpty.hidden = false;
  releaseSnapshot();
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
  drawProcess(video, cropPreview, skeletonPreview, []);
  rawLabel = "none";
  stableLabel = "none";
  fingerReport = null;
  classifyMs = 0;
  handCount = 0;
  stabilizer.reset();
  if (round.phase === "countdown" || round.phase === "capture") {
    round = {
      ...round,
      phase: "idle",
      locked: false,
      countdown: null,
      cpu: null,
      startedAt: null,
      samples: [],
      user: null,
      outcome: null,
      revealedCpu: null,
    };
    modelStatus.textContent = "摄像头已关闭，未完成的一局已取消，不计分。";
  } else {
    modelStatus.textContent = message;
  }
  render();
}

function shutdown(): void {
  stopCamera("页面已关闭。");
  landmarker?.close();
  landmarker = null;
  drawing.close();
}

function infer(now: number): void {
  const capturing = mode === "play" && round.phase === "capture";
  if (!landmarker || !cameraOn || video.readyState < 2 || frozen ||
      (mode === "play" && round.phase === "result") ||
      (!capturing && now - lastInfer < 50)) return;
  lastInfer = now;
  syncCanvas(video, overlay);
  // Freeze the precise frame that is sent to the detector, not a later video frame.
  if (capturing) {
    if (!video.videoWidth || !video.videoHeight) return;
    snapshot.width = video.videoWidth;
    snapshot.height = video.videoHeight;
    const context = snapshot.getContext("2d");
    if (!context) return;
    context.drawImage(video, 0, 0, snapshot.width, snapshot.height);
  }
  const timestamp = Math.max(performance.now(), lastTimestamp + 1);
  lastTimestamp = timestamp;
  const started = performance.now();
  let result;
  try {
    result = landmarker.detectForVideo(capturing ? snapshot : video, timestamp);
  } catch (error) {
    console.error(error);
    stopCamera("识别中断。");
    setError("识别过程中断。请重新启动摄像头。");
    return;
  }
  inferMs = performance.now() - started;
  handCount = result.landmarks.length;
  drawHands(drawing, overlayCtx, result.landmarks, showLandmarks || capturing);
  if (handCount === 0) {
    rawLabel = "none";
    fingerReport = null;
    classifyMs = 0;
    drawProcess(video, cropPreview, skeletonPreview, []);
  } else {
    const index = largestHand(result.landmarks);
    const image = result.landmarks[index] ?? [];
    const world = result.worldLandmarks[index];
    const classifyStarted = performance.now();
    const classified = classifyHand(image, world);
    rawLabel = classified.label;
    fingerReport = classified.fingers;
    // Keep the original geometry display, but classify valid 3D hands with MLP.
    // Use the same palm-size and landmark checks as the training pipeline.
    const validWorld = world?.length === 21 &&
      world.every(p => [p.x, p.y, p.z].every(Number.isFinite)) &&
      dist(world[5]!, world[17]!) >= 1e-6;
    if (gestureModel && validWorld && image.length === 21 &&
        dist(image[5]!, image[17]!) >= 0.015) {
      rawLabel = predictTrainedGesture(gestureModel, world);
    }
    classifyMs = performance.now() - classifyStarted;
    if (mode === "show") drawProcess(video, cropPreview, skeletonPreview, image);
  }
  if (capturing) {
    stableLabel = rawLabel;
    round = tickRound(round, performance.now(), rawLabel);
    frozen = true;
  } else {
    stableLabel = stabilizer.push(rawLabel);
  }
}

function releaseSnapshot(): void {
  frozen = false;
  snapshot.getContext("2d")?.clearRect(0, 0, snapshot.width, snapshot.height);
  snapshot.hidden = true;
  snapshotTag.hidden = true;
  video.hidden = false;
  overlayCtx.clearRect(0, 0, overlay.width, overlay.height);
}

function largestHand(hands: NormalizedLandmark[][]): number {
  let best = 0;
  let bestSize = -1;
  hands.forEach((hand, index) => {
    const indexMcp = hand[5];
    const pinkyMcp = hand[17];
    if (!indexMcp || !pinkyMcp) return;
    const size = Math.hypot(indexMcp.x - pinkyMcp.x, indexMcp.y - pinkyMcp.y);
    if (size > bestSize) {
      bestSize = size;
      best = index;
    }
  });
  return best;
}

function setMode(next: "show" | "play"): void {
  if (round.locked) return;
  if (next !== mode) {
    releaseSnapshot();
    stabilizer.reset();
    if (mode === "play") {
      round = { ...createRoundState(), scores: round.scores, roundToken: round.roundToken };
    }
  }
  mode = next;
  if (next === "show") drawProcess(video, cropPreview, skeletonPreview, []);
  modeShow.setAttribute("aria-pressed", String(next === "show"));
  modePlay.setAttribute("aria-pressed", String(next === "play"));
  render();
}

function render(): void {
  const playing = mode === "play";
  app.dataset.mode = mode;
  modeTitle.textContent = playing ? "人机对战" : "识别展示";
  battle.hidden = !playing;
  computer.hidden = !playing;
  versus.hidden = !playing;
  playerTag.hidden = !playing;
  snapshot.hidden = !frozen;
  snapshotTag.hidden = !frozen;
  video.hidden = frozen;
  process.hidden = playing;
  modeShow.hidden = !playing;
  modePlay.hidden = playing;
  cameraButton.setAttribute("aria-pressed", String(cameraOn));
  cameraButton.disabled = !landmarker && !cameraOn;
  startButton.disabled = !cameraOn || round.locked || !landmarker || round.phase === "result";
  continueButton.disabled = !cameraOn || round.locked || !landmarker || round.phase !== "result";
  resetButton.disabled = round.locked;
  modeShow.disabled = round.locked;
  modePlay.disabled = round.locked;

  gesture.textContent = LABEL_TEXT[stableLabel];
  gesture.dataset.label = stableLabel;
  handHint.textContent =
    frozen ? "本局手势已锁定，点击继续开始下一局。" :
    handCount > 1 ? "检测到多只手，当前只判断较大的一只。" : "请只伸出一只手，掌心面向摄像头。";

  for (const item of document.querySelectorAll<HTMLElement>("#fingers li, #process-fingers li")) {
    const name = item.dataset.finger as keyof FingerReport | undefined;
    const strong = item.querySelector("strong");
    if (!name || !strong) continue;
    strong.textContent = fingerReport ? FINGER_STATE_TEXT[fingerReport[name]] : "—";
    strong.dataset.state = fingerReport?.[name] ?? "ambiguous";
  }

  debugText.textContent = [
    `原始结果：${LABEL_TEXT[rawLabel]}`,
    `稳定结果：${LABEL_TEXT[stableLabel]}`,
    `手数：${handCount}`,
    `关键点推理：${inferMs.toFixed(1)} ms`,
    `手势分类：${classifyMs.toFixed(2)} ms`,
    `分类器：${gestureModel ? "MLP" : "几何规则"}`,
    `设备：CPU`,
    `模式：${mode === "show" ? "识别展示" : "人机对战"}`,
    `对局：${round.phase}`,
  ].join("\n");

  if (!playing) {
    stageBanner.hidden = true;
    return;
  }

  scoreWin.textContent = String(round.scores.win);
  scoreLose.textContent = String(round.scores.lose);
  scoreTie.textContent = String(round.scores.tie);
  const symbols = { rock: "✊︎", scissors: "✌︎", paper: "✋︎" };
  cpuSymbol.textContent = round.revealedCpu ? symbols[round.revealedCpu] :
    round.countdown ? String(round.countdown) : round.phase === "capture" ? "…" : "?";
  cpuMove.textContent = round.revealedCpu ? LABEL_TEXT[round.revealedCpu] :
    round.locked ? "准备出拳" : "等待开始";
  outcome.hidden = round.outcome === null;
  phaseLabel.hidden = round.outcome !== null;
  if (round.phase === "countdown" && round.countdown) {
    phaseLabel.textContent = "倒计时";
    stageBanner.hidden = false;
    stageBanner.textContent = String(round.countdown);
  } else if (round.phase === "capture") {
    phaseLabel.textContent = "正在锁定出拳";
    stageBanner.hidden = false;
    stageBanner.textContent = "出拳";
  } else if (round.outcome) {
    phaseLabel.textContent = "本局结果";
    stageBanner.hidden = true;
    outcome.hidden = false;
    outcome.textContent = OUTCOME_TEXT[round.outcome];
    outcome.dataset.outcome = round.outcome;
  } else {
    phaseLabel.textContent = "准备";
    outcome.hidden = true;
    stageBanner.hidden = true;
  }
}

function setError(message: string): void {
  errorBox.hidden = false;
  errorBox.textContent = message;
}

function clearError(): void {
  errorBox.hidden = true;
  errorBox.textContent = "";
}

function required<T extends HTMLElement>(selector: string): T {
  const element = document.querySelector<T>(selector);
  if (!element) throw new Error(`缺少页面元素 ${selector}`);
  return element;
}
