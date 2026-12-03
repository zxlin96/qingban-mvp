import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatManager } from '../js/chat-manager.js';
import { loadNutritionProgress, readCalorieGoal, renderNutritionProgress } from '../js/nutrition-progress.js';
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

test('热量目标取营养目标节中的明确数值，忽略代谢值和范围', () => {
  assert.equal(readCalorieGoal(`## 最新数据\n- 基础代谢: 1620 kcal\n${plan}`), 2049);
  assert.equal(readCalorieGoal('## 营养目标\n- 每日热量: 待计算\n## 最新数据\n- 每日热量: 1800 kcal'), null);
  assert.equal(readCalorieGoal('## 营养目标\n- 每日热量: 1700-1900 kcal'), null);
});

test('同轮双写只生成一张卡，读取饮食文件的整日汇总', async () => {
  const fm = mockFm({
    'BODY_METRICS.md': plan,
    [path]: '## 晚餐\n- 估算热量：611 千卡\n\n## 当日汇总\n- 总估算热量：约 1645 千卡'
  });
  const snapshots = await loadNutritionProgress([write(path), metrics(date, 611)], fm, exercise(1, 1, 162));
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
  const snapshots = await loadNutritionProgress([write(priorPath, 'append_file'), write(path)], fm, history);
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
  const snapshots = await loadNutritionProgress([metrics(date, 2100)], fm, exercise(0, 0, 0));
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
  assert.deepEqual(await loadNutritionProgress(logs, fm, exercise(0, 0, 0)), []);
});

test('对话历史保留进度卡当时的数据，模型历史只包含文字', async () => {
  const fm = mockFm();
  const history = new ChatManager(fm);
  const snapshot = [{ date, intake: 1645, goal: 2049, exercise: 0 }];
  history.addAssistantMessage('晚餐已记录。', snapshot);
  assert.deepEqual((await new ChatManager(fm).loadHistory()).history, [
    { role: 'assistant', content: '晚餐已记录。', _nutritionProgress: snapshot }
  ]);
  assert.deepEqual(history.getHistory(), [{ role: 'assistant', content: '晚餐已记录。' }]);
});
