import { DrawingUtils, HandLandmarker, type NormalizedLandmark } from "@mediapipe/tasks-vision";

export function syncCanvas(video: HTMLVideoElement, canvas: HTMLCanvasElement): void {
  if (video.videoWidth === 0 || video.videoHeight === 0) return;
  if (canvas.width !== video.videoWidth || canvas.height !== video.videoHeight) {
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
  }
}

export function drawHands(
  utils: DrawingUtils,
  ctx: CanvasRenderingContext2D,
  hands: NormalizedLandmark[][],
  enabled: boolean,
): void {
  ctx.clearRect(0, 0, ctx.canvas.width, ctx.canvas.height);
  if (!enabled || hands.length === 0) return;
  const lineWidth = Math.max(3, ctx.canvas.width / 220);
  const radius = Math.max(3.5, ctx.canvas.width / 170);
  for (const landmarks of hands) {
    utils.drawConnectors(landmarks, HandLandmarker.HAND_CONNECTIONS, {
      color: "#3289cf",
      lineWidth,
    });
    utils.drawLandmarks(landmarks, {
      color: "#ffffff",
      fillColor: "#3289cf",
      lineWidth: 1,
      radius,
    });
  }
}

/** Display a crop derived from the detected landmarks, alongside its skeleton. */
export function drawProcess(
  video: HTMLVideoElement,
  crop: HTMLCanvasElement,
  skeleton: HTMLCanvasElement,
  landmarks: NormalizedLandmark[],
): void {
  const photo = crop.getContext("2d");
  const bones = skeleton.getContext("2d");
  if (!photo || !bones) return;
  photo.clearRect(0, 0, crop.width, crop.height);
  bones.clearRect(0, 0, skeleton.width, skeleton.height);
  const ready = landmarks.length === 21 && video.videoWidth > 0 && video.videoHeight > 0;
  crop.parentElement?.classList.toggle("ready", ready);
  skeleton.parentElement?.classList.toggle("ready", ready);
  if (!ready) return;

  const xs = landmarks.map(point => point.x * video.videoWidth);
  const ys = landmarks.map(point => point.y * video.videoHeight);
  const left = Math.min(...xs);
  const top = Math.min(...ys);
  const right = Math.max(...xs);
  const bottom = Math.max(...ys);
  const pad = Math.max(right - left, bottom - top) * 0.22;
  const x = Math.max(0, left - pad);
  const y = Math.max(0, top - pad);
  const w = Math.min(video.videoWidth, right + pad) - x;
  const h = Math.min(video.videoHeight, bottom + pad) - y;
  if (w <= 0 || h <= 0) return;

  const scale = Math.min(crop.width / w, crop.height / h);
  const dx = (crop.width - w * scale) / 2;
  const dy = (crop.height - h * scale) / 2;
  photo.save();
  photo.translate(crop.width, 0);
  photo.scale(-1, 1);
  photo.drawImage(video, x, y, w, h, dx, dy, w * scale, h * scale);
  photo.restore();

  const points = landmarks.map((_, i) => ({
    x: skeleton.width - (dx + (xs[i]! - x) * scale),
    y: dy + (ys[i]! - y) * scale,
  }));
  bones.strokeStyle = "#487fa8";
  bones.lineWidth = 2.5;
  bones.lineCap = "round";
  for (const { start, end } of HandLandmarker.HAND_CONNECTIONS) {
    bones.beginPath();
    bones.moveTo(points[start]!.x, points[start]!.y);
    bones.lineTo(points[end]!.x, points[end]!.y);
    bones.stroke();
  }
  for (const point of points) {
    bones.beginPath();
    bones.arc(point.x, point.y, 3.8, 0, Math.PI * 2);
    bones.fillStyle = "#487fa8";
    bones.fill();
    bones.strokeStyle = "#fffdf9";
    bones.lineWidth = 1.2;
    bones.stroke();
    bones.strokeStyle = "#487fa8";
  }
}
