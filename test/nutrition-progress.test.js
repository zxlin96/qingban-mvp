import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatManager } from '../js/chat-manager.js';
import { loadNutritionProgress, readNutritionGoals, renderNutritionProgress } from '../js/nutrition-progress.js';
import { mockFm } from './helpers.mjs';

const date = '2026-12-03';
const path = `diet/${date}.md`;
const plan = '## 营养目标\n- **每日热量目标**：约 2049 千卡/天';
const write = (path, tool = 'write_file') => ({ tool, args: { path }, result: `Written 48 chars to ${path}` });
const metrics = (date, total, args = { meals: [{ name: '晚餐', kcal: 611 }] }) => ({
  tool: 'record_metrics', args, result: JSON.stringify({ success: true, date, total })
});
const exercise = (count, estimatedCount, totalKcal) => ({
  getDaySummary: async () => ({ count, estimatedCount, totalKcal })
});

test('明确数值和区间都取自营养目标节，代谢值不作为热量目标', () => {
  assert.deepEqual(readNutritionGoals(`## 最新数据\n- 基础代谢: 1620 kcal\n${plan}`).total, { min: 2049, max: 2049 });
  assert.equal(readNutritionGoals('## 营养目标\n- 每日热量: 待计算\n## 最新数据\n- 每日热量: 1800 kcal').total, undefined);
  assert.deepEqual(readNutritionGoals('## 营养目标\n- 每日热量: 1700-1900 kcal').total, { min: 1700, max: 1900 });
});

test('同轮双写只生成一张卡，读取饮食文件的整日汇总', async () => {
  const fm = mockFm({
    'BODY_METRICS.md': plan,
    [path]: '## 晚餐\n- 估算热量：611 千卡\n\n## 当日汇总\n- 总估算热量：约 1645 千卡'
  });
  const snapshots = await loadNutritionProgress([write(path), metrics(date, 611)], fm, exercise(1, 1, 162), date);
  assert.deepEqual(snapshots, [{ date, intake: 1645, goal: 2049, exercise: 162 }]);
  const html = renderNutritionProgress(snapshots);
  assert.match(html, /stroke-dasharray="80\.28 100"/);
  assert.match(html, /剩余热量<\/dt>\s*<dd>404 /);
  assert.match(html, /估算运动消耗<\/dt><dd>162 /);
});

test('只写饮食文件时显示更新后的总量，多日补录保留各自日期与运动信息', async () => {
  const prior = '2026-12-02';
  const priorPath = `diet/${prior}.md`;
  const fm = mockFm({ [path]: '## 当日汇总\n- 总估算热量: 0 kcal', [priorPath]: '## 当日汇总\n- 总估算热量: 756 kcal' });
  const history = {
    getDaySummary: async day => day === prior
      ? { count: 1, estimatedCount: 0, totalKcal: 0 }
      : { count: 0, estimatedCount: 0, totalKcal: 0 }
  };
  const snapshots = await loadNutritionProgress([write(priorPath, 'append_file'), write(path)], fm, history, date);
  assert.deepEqual(snapshots, [
    { date: prior, intake: 756, goal: null, exercise: null },
    { date, intake: 0, goal: null, exercise: 0 }
  ]);
  const html = renderNutritionProgress(snapshots);
  assert.match(html, /未设热量目标/);
  assert.doesNotMatch(html, /stroke-dasharray/);
  assert.match(html, /暂无估算/);
});

test('只有结构化写入成功时用返回值，超过目标时环形封顶并显示超出量', async () => {
  const fm = mockFm({ 'BODY_METRICS.md': plan });
  const snapshots = await loadNutritionProgress([metrics(date, 2100)], fm, exercise(0, 0, 0), date);
  assert.deepEqual(snapshots, [{ date, intake: 2100, goal: 2049, exercise: 0 }]);
  const html = renderNutritionProgress(snapshots);
  assert.match(html, /stroke-dasharray="100\.00 100"/);
  assert.match(html, /超出目标<\/dt>\s*<dd>51 /);
});

test('只读、保存失败、单独称重或汇总缺失的回复不生成卡片', async () => {
  const fm = mockFm({ [path]: '## 晚餐\n- 估算热量: 611 kcal' });
  const logs = [
    { ...write(path), tool: 'read_file' },
    { ...write(path), result: 'Error: write failed' },
    { ...metrics(date, 1645), result: '{"success":false}' },
    metrics(date, 1645, { weight: 85, meals: [] }),
    metrics(date, 1645, { weight: 85, meals: [{ name: '晚餐', kcal: 0 }] }),
    write(path)
  ];
  assert.deepEqual(await loadNutritionProgress(logs, fm, exercise(0, 0, 0), date), []);
});

test('补录使用历史热量区间，支持低于、处于和超出目标区间', async () => {
  const past = '2026-12-02';
  const pastPath = `diet/${past}.md`;
  const fm = mockFm({
    'BODY_METRICS.md': plan,
    '.meta/nutrition-goals.json': JSON.stringify([{ date: past, goals: { total: { min: 1700, max: 1900 } } }]),
    [pastPath]: '## 当日汇总\n- 总估算热量: 1645 kcal'
  });
  const [snapshot] = await loadNutritionProgress([write(pastPath)], fm, exercise(0, 0, 0), date);
  assert.deepEqual(snapshot.goal, { min: 1700, max: 1900 });
  const low = renderNutritionProgress([snapshot]);
  assert.match(low, /目标 .*1,700–1,900 千卡/);
  assert.match(low, /nutrition-progress-range/);
  assert.doesNotMatch(low, /nutrition-progress-ring|2,049/);
  assert.match(low, /距目标下限<\/dt><dd>55 /);
  assert.match(renderNutritionProgress([{ ...snapshot, intake: 1900 }]), /在目标范围内/);
  assert.match(renderNutritionProgress([{ ...snapshot, intake: 2000 }]), /超出目标上限<\/dt><dd>100 /);
  const [older] = await loadNutritionProgress([metrics('2026-12-01', 1400)], fm, exercise(0, 0, 0), date);
  assert.equal(older.goal, null);
});

test('缺热量目标时按实际营养数据呈现，缺项不画比例，只有热量时收起占位图', async () => {
  const summary = '## 当日汇总\n- 总估算热量: 210 kcal\n- 总碳水: 25 克\n- 总蛋白质: 13 克\n- 总脂肪: 6.6 克';
  const fm = mockFm({ [path]: summary });
  const save = async () => (await loadNutritionProgress([write(path)], fm, exercise(0, 0, 0), date))[0];
  const snapshot = await save();
  assert.deepEqual(snapshot.nutrients, { carbs: 25, protein: 13, fat: 6.6 });
  const full = renderNutritionProgress([snapshot]);
  assert.match(full, /营养构成 · 按克数/);
  assert.match(full, /脂肪<\/dt><dd>6\.6 克/);
  assert.match(full, /nutrition-progress-composition/);
  assert.doesNotMatch(full, /nutrition-progress-ring|剩余热量|估算运动消耗/);
  await fm.writeFile(path, summary.replace('- 总碳水: 25 克\n', ''));
  const partial = renderNutritionProgress([await save()]);
  assert.match(partial, /已记录营养.*蛋白质/s);
  assert.doesNotMatch(partial, /nutrition-progress-composition|碳水/);
  const oldSnapshot = renderNutritionProgress([{ date, intake: 210, goal: null, exercise: 0 }]);
  assert.match(oldSnapshot, /210 .*未设热量目标/s);
  assert.doesNotMatch(oldSnapshot, /nutrition-progress-ring|nutrition-progress-composition|nutrition-progress-stats/);
});

test('对话历史保留进度卡当时的数据，模型历史只包含文字', async () => {
  const fm = mockFm();
  const history = new ChatManager(fm);
  const snapshot = [{ date, intake: 1645, goal: { min: 1700, max: 1900 }, exercise: 0, nutrients: { protein: 84 } }];
  history.addAssistantMessage('晚餐已记录。', snapshot);
  assert.deepEqual((await new ChatManager(fm).loadHistory()).history, [
    { role: 'assistant', content: '晚餐已记录。', _nutritionProgress: snapshot }
  ]);
  assert.deepEqual(history.getHistory(), [{ role: 'assistant', content: '晚餐已记录。' }]);
});
