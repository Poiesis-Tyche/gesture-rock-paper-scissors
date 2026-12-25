# 来源说明

本目录的页面、手势规则、对局状态机、样式和测试都是为课堂演示新写的。没有从缺少许可证的仓库复制实现。

## 实际使用

| 材料 | 版本 | 许可证 | 用途 |
| --- | --- | --- | --- |
| [@mediapipe/tasks-vision](https://www.npmjs.com/package/@mediapipe/tasks-vision) | 1.1.1 | Apache-2.0 | `HandLandmarker`、`FilesetResolver`、`DrawingUtils`、`HAND_CONNECTIONS` |
| MediaPipe WASM | 随 1.1.1 发布 | Apache-2.0 | `npm install` 时复制到 `public/wasm`。许可证文件在 `public/wasm/LICENSE` |
| [hand_landmarker.task](https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task) | float16 / 1 | Apache-2.0 | 手掌检测与 21 个关键点。安装时下载到 `public/models` |
| [Vite](https://vite.dev/) | 7.3.7 | MIT | 开发服务器和构建 |
| TypeScript | 5.9.x | Apache-2.0 | 类型检查 |
| Vitest | 3.2.7 | MIT | 单元测试 |

## 官方文档

- [Hand landmarks detection guide for Web](https://developers.google.com/edge/mediapipe/solutions/vision/hand_landmarker/web_js)，查阅于 2026-10-15。
- [HandLandmarkerResult](https://developers.google.com/edge/api/mediapipe/js/tasks-vision.handlandmarkerresult)。当前结果字段使用 `landmarks`、`worldLandmarks`、`handedness`。`handednesses` 已标记为过时，本项目没有使用它。
- 运行模式使用文档中的 `"VIDEO"`，调用 `detectForVideo(video, timestamp)`。
- 模型与 WASM 按文档放到项目本地，不在运行时访问 jsDelivr。

## 查阅过但没有复制代码的仓库

这些项目能对上“剪刀石头布”或“手势”，但不适合直接复用：

- [kairess/Rock-Paper-Scissors-Machine](https://github.com/kairess/Rock-Paper-Scissors-Machine)：Python、KNN，页面未显示可复用许可证。
- [ntu-rris/google-mediapipe](https://github.com/ntu-rris/google-mediapipe)：Python 示例，许可证不明确。
- [aryan7781/Stone-Paper-Scissor](https://github.com/aryan7781/Stone-Paper-Scissor)、[stefanluncanu24/RockPaperScissors-using-MediaPipe-Cv2](https://github.com/stefanluncanu24/RockPaperScissors-using-MediaPipe-Cv2)：依赖自行训练的分类器，不是浏览器里可直接运行的规则。

手势规则参考的是 MediaPipe 公开的 21 点定义：拇指 1–4，食指 5–8，中指 9–12，无名指 13–16，小指 17–20。伸直与弯曲的阈值、平滑和对局流程是本项目自己确定的，并用合成关键点做了测试。

## 本项目新增的内容

- 旋转不敏感的手指伸直/弯曲判断，以及“不确定”分支。
- 标签平滑、倒计时、采样窗口、胜负和比分。
- 中文双模式界面。
- 摄像头生命周期、本地模型和失败提示。
