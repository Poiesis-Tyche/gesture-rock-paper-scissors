# 摄像头剪刀石头布

此仓库为《计算机科学与技术导论》课程展示代码。

## 快速开始

使用 Node.js 22，推荐在桌面浏览器打开终端显示的本地地址。首次安装会下载 MediaPipe 模型。

```bash
npm ci
npm run dev
```

## 实现原理

MediaPipe 从摄像头帧中提取 21 个手部关键点。几何分析用于显示手指状态。有效的三维关键点可交给 MLP，区分剪刀、石头和布。

- `src/classifier.ts` 加载并运行训练好的分类器。
- `src/gesture.ts` 根据关键点计算手指几何状态。
- `src/game.ts` 管理对战逻辑。
- `npm test` 运行逻辑测试，`npm run build` 构建页面。

第三方模型及依赖见 [来源说明](SOURCES.md)。

## 作者

| 姓名 | 学号 |
| --- | --- |
| HuYunjia | 2552189 |
