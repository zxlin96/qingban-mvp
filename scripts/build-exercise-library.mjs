// build-exercise-library.mjs — 从 free-exercise-db 源 JSON 生成 js/exercise-library-data.js
// 用法: node scripts/build-exercise-library.mjs <源 exercises.json 路径>
// 数据源: https://github.com/yuhonas/free-exercise-db （dist/exercises.json）
// License: Unlicense（公共领域），可自由打包分发
// 生成物为单文件 ES module（export const EXERCISE_LIBRARY_DATA），随 js/ 目录三端同步

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'js', 'exercise-library-data.js');

const src = process.argv[2];
if (!src) {
  console.error('用法: node scripts/build-exercise-library.mjs <源 exercises.json 路径>');
  process.exit(1);
}

const raw = JSON.parse(readFileSync(src, 'utf8'));
if (!Array.isArray(raw) || raw.length === 0) {
  console.error('源数据不是非空数组');
  process.exit(1);
}

// 校验 + 按 id 去重（保留首个）
const seen = new Set();
const list = [];
for (const e of raw) {
  if (!e || typeof e.id !== 'string' || typeof e.name !== 'string' || !Array.isArray(e.instructions)) {
    console.error('存在缺字段的条目:', JSON.stringify(e).slice(0, 120));
    process.exit(1);
  }
  if (seen.has(e.id)) continue;
  seen.add(e.id);
  list.push({
    id: e.id,
    name: e.name,
    force: e.force ?? null,
    level: e.level ?? null,
    mechanic: e.mechanic ?? null,
    equipment: e.equipment ?? null,
    primaryMuscles: e.primaryMuscles ?? [],
    secondaryMuscles: e.secondaryMuscles ?? [],
    instructions: e.instructions,
    category: e.category ?? null,
    images: e.images ?? []
  });
}

const header = `// exercise-library-data.js — 健身动作库数据（共 ${list.length} 个动作）
// 由 scripts/build-exercise-library.mjs 生成，请勿手改
// 数据源: free-exercise-db (https://github.com/yuhonas/free-exercise-db)，License: Unlicense（公共领域）
// images 字段为源站相对路径；本地动画图由 images/exercises/<id>.0.webp / .1.webp 提供
`;

writeFileSync(OUT, header + 'export const EXERCISE_LIBRARY_DATA = ' + JSON.stringify(list) + ';\n');
console.log(`已生成 ${OUT}：${list.length} 个动作，${(JSON.stringify(list).length / 1024).toFixed(0)}KB`);
