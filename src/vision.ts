import { FilesetResolver, HandLandmarker } from "@mediapipe/tasks-vision";

export async function loadHandLandmarker(
  numHands: number,
  onProgress: (message: string, ratio: number | null) => void,
): Promise<HandLandmarker> {
  onProgress("正在加载手部模型…", 0);
  const modelUrl = new URL(`${import.meta.env.BASE_URL}models/hand_landmarker.task`, window.location.href);
  const response = await fetch(modelUrl);
  if (!response.ok) {
    throw new Error("模型文件缺失。请在项目目录重新执行 npm install，确认模型下载成功后再刷新。");
  }
  const model = await readWithProgress(response, (ratio) => onProgress("正在加载手部模型…", ratio));
  onProgress("正在初始化识别引擎…", null);
  const wasmRoot = new URL(`${import.meta.env.BASE_URL}wasm`, window.location.href).href;
  const files = await FilesetResolver.forVisionTasks(wasmRoot);
  return HandLandmarker.createFromOptions(files, {
    baseOptions: {
      modelAssetBuffer: model,
      delegate: "CPU",
    },
    runningMode: "VIDEO",
    numHands,
    minHandDetectionConfidence: 0.6,
    minHandPresenceConfidence: 0.55,
    minTrackingConfidence: 0.5,
  });
}

async function readWithProgress(response: Response, onRatio: (ratio: number | null) => void): Promise<Uint8Array> {
  const total = Number(response.headers.get("content-length")) || 0;
  if (!response.body) {
    const data = new Uint8Array(await response.arrayBuffer());
    onRatio(1);
    return data;
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!value) continue;
    chunks.push(value);
    received += value.byteLength;
    onRatio(total > 0 ? received / total : null);
  }
  const model = new Uint8Array(received);
  let offset = 0;
  for (const chunk of chunks) {
    model.set(chunk, offset);
    offset += chunk.byteLength;
  }
  onRatio(1);
  return model;
}

export function cameraErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "PermissionDeniedError") {
      return "摄像头权限被拒绝。请在浏览器地址栏允许摄像头，然后重新点击启动。";
    }
    if (error.name === "NotFoundError" || error.name === "DevicesNotFoundError") {
      return "没有找到可用的摄像头。请连接摄像头后重试。";
    }
    if (error.name === "NotReadableError" || error.name === "TrackStartError" || error.name === "AbortError") {
      return "摄像头被其他程序占用，或暂时无法打开。请关闭占用摄像头的软件后重试。";
    }
    if (error.name === "SecurityError") {
      return "浏览器阻止了摄像头。请通过 localhost 打开页面，并允许摄像头权限。";
    }
  }
  if (error instanceof Error && error.message) return error.message;
  return "无法打开摄像头。请检查系统权限后重试。";
}

export async function openCamera(video: HTMLVideoElement): Promise<MediaStream> {
  if (!window.isSecureContext) {
    throw new Error("当前地址不是安全上下文。请通过 localhost 打开页面后再使用摄像头。");
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    throw new Error("当前浏览器不能打开摄像头。请改用最新版 Chrome 或 Edge。");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
  });
  video.srcObject = stream;
  video.muted = true;
  await video.play();
  return stream;
}

export function closeCamera(video: HTMLVideoElement, stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
  video.srcObject = null;
}
