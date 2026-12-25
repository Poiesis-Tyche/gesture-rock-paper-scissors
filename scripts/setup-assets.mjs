import { createWriteStream, existsSync, statSync } from "node:fs";
import { cp, mkdir, rename, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pipeline } from "node:stream/promises";
import { Readable } from "node:stream";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const wasmSource = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const wasmDest = path.join(root, "public", "wasm");
const modelDest = path.join(root, "public", "models", "hand_landmarker.task");
const modelUrls = [
  "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
];

async function copyWasm() {
  if (!existsSync(wasmSource)) {
    throw new Error("未找到 @mediapipe/tasks-vision 的 wasm 目录，请先完成 npm install。");
  }
  await mkdir(wasmDest, { recursive: true });
  await cp(wasmSource, wasmDest, { recursive: true });
  const license = path.join(root, "node_modules", "@mediapipe", "tasks-vision", "LICENSE");
  if (existsSync(license)) {
    await cp(license, path.join(wasmDest, "LICENSE"));
  }
  console.log("已复制 MediaPipe WASM 到 public/wasm");
}

async function downloadModel() {
  await mkdir(path.dirname(modelDest), { recursive: true });
  if (existsSync(modelDest) && statSync(modelDest).size > 1_000_000) {
    console.log("手部模型已存在，跳过下载");
    return;
  }
  let lastError = "未知错误";
  for (const url of modelUrls) {
    try {
      const response = await fetch(url);
      if (!response.ok || !response.body) {
        lastError = `${response.status} ${response.statusText}`;
        continue;
      }
      const temp = `${modelDest}.download`;
      await pipeline(Readable.fromWeb(response.body), createWriteStream(temp));
      const size = (await stat(temp)).size;
      if (size < 1_000_000) {
        lastError = `文件过小（${size} 字节）`;
        continue;
      }
      await rename(temp, modelDest);
      console.log(`手部模型已保存到 public/models/hand_landmarker.task（${size} 字节）`);
      return;
    } catch (error) {
      lastError = error instanceof Error ? error.message : String(error);
    }
  }
  throw new Error(`手部模型下载失败：${lastError}`);
}

await copyWasm();
await downloadModel();
