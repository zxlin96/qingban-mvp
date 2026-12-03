# images/exercises/ — 健身动作动画帧图

- **来源**: [free-exercise-db](https://github.com/yuhonas/free-exercise-db)，License: **Unlicense（公共领域）**，可自由打包分发
- **结构**: 每个动作 2 帧 — `<动作id>.0.webp`（起始姿势）/ `<动作id>.1.webp`（结束姿势），共 873 个动作 1746 张，约 18MB
- **动画原理**: 前端卡片 CSS 双帧轮播（`css/style.css` 的 `exFrameSwap`），无需视频/GIF
- **再生成**: `scripts/build-exercise-images.mjs`（需临时 `npm install --no-save sharp`）
- **已知缺图**: 3 个动作源站即缺图（Kettlebell_Halo / Kettlebell_Halo_With_Overhead_Extension / Kettlebell_Overhead_Triceps_Extension），卡片会自动隐藏动画区
- 数据文件（动作名称/器械/步骤）在 `js/exercise-library-data.js`，由 `scripts/build-exercise-library.mjs` 生成
