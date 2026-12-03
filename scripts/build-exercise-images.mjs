// build-exercise-images.mjs — 一次性工具：free-exercise-db 动作帧图 → 360px WebP
// 用法:
//   1. 下载源仓库: https://codeload.github.com/yuhonas/free-exercise-db/tar.gz/refs/heads/main 解压
//   2. 临时安装 sharp（不纳入项目依赖）: npm install --no-save sharp
//   3. node scripts/build-exercise-images.mjs <源仓库 exercises 目录> images/exercises
// 每个动作目录含 0.jpg / 1.jpg 两帧 → 输出 <动作id>.0.webp / <动作id>.1.webp
// 前端卡片用 CSS 双帧轮播实现动画（见 css/style.css 的 exFrameSwap）
import { readdirSync, statSync, mkdirSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import sharp from 'sharp';

const [srcDir, outDir] = process.argv.slice(2);
if (!srcDir || !outDir) {
  console.error('用法: node scripts/build-exercise-images.mjs <源 exercises 目录> <输出目录>');
  process.exit(1);
}
mkdirSync(outDir, { recursive: true });

const ids = readdirSync(srcDir).filter(d => {
  try { return statSync(join(srcDir, d)).isDirectory(); } catch { return false; }
});

let done = 0, missing = 0, failed = 0;
const queue = [];
for (const id of ids) {
  for (const frame of ['0', '1']) {
    const src = join(srcDir, id, `${frame}.jpg`);
    if (!existsSync(src)) { missing++; continue; }
    queue.push({ src, dst: join(outDir, `${id}.${frame}.webp`) });
  }
}

const POOL = 8;
async function worker() {
  while (queue.length) {
    const job = queue.shift();
    try {
      await sharp(job.src)
        .resize({ width: 360, withoutEnlargement: true })
        .webp({ quality: 62 })
        .toFile(job.dst);
      done++;
    } catch (err) {
      failed++;
      console.error('失败:', job.src, err.message);
    }
  }
}
await Promise.all(Array.from({ length: POOL }, worker));
console.log(`完成: ${done} 张，缺帧: ${missing}，失败: ${failed}，动作数: ${ids.length}`);
