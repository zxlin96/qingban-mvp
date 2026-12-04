import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDietInsight, loadDietInsight, parseMealFoods } from '../js/diet-insights.js';
import { buildHealthFeed, healthReference, resolveHealthReference } from '../js/health-feed.js';
import { mockFm } from './helpers.mjs';

const today = '2026-12-03';
const diet = foods => `## 早餐\n- 食物: ${foods}\n`;

test('只统计已记录的餐食，按名称去重并去掉分量', () => {
  const names = parseMealFoods([
    '## 早餐',
    '- **食物**：鸡蛋2个、豆浆1杯、面包（2片，40g）',
    '## 午餐',
    '### 餐食明细',
    '- 食物: 白米饭1碗、鸡蛋（1个）、排骨炖土豆',
    '### 晚餐建议',
    '- 食物: 香蕉',
    '## 夜宵（没吃）',
    '- 食物: 面条',
    '## 当日汇总',
    '- 食物: 牛奶、酸奶'
  ].join('\n'));
  assert.deepEqual(names, ['鸡蛋', '豆浆', '面包', '白米饭', '排骨炖土豆']);
});

test('只用实吃日志做两期对照，分类清单中未吃的品种不会算进去', () => {
  const periods = [
    { date: today, names: ['鸡蛋', '燕麦', '燕麦'] },
    { date: '2026-12-02', names: ['鸡蛋', '南瓜'] },
    { date: '2026-12-01', names: ['鸡蛋', '酸奶'] },
    { date: '2026-11-26', names: ['鸡蛋', '米饭'] },
    { date: '2026-11-25', names: ['鸡蛋'] },
    { date: '2026-11-24', names: ['面包'] }
  ];
  const indexed = '## 主食\n- 燕麦（有时早餐）\n- 面包\n## 蛋白质\n- 鸡蛋\n- 酸奶\n- 未在日志里的食物';
  const result = buildDietInsight(today, periods, indexed);
  assert.equal(result.facts.currentOnlyFoodCount, 3);
  assert.equal(result.facts.distinctFoodNames, 4);
  assert.deepEqual(result.facts.mostRepeated, { name: '鸡蛋', days: 3 });
  assert.deepEqual(result.chart.groups, [{ label: '主食', count: 1 }, { label: '蛋白质', count: 2 }, { label: '未分类', count: 1 }]);
  assert.ok(result.paths.includes('diet/2026-11-25.md'));
  assert.equal(result.evidence.length, 7);
  const partial = buildDietInsight(today, periods.slice(0, 4), indexed);
  assert.equal(partial.facts.currentOnlyFoodCount, undefined);
  assert.match(partial.title, /鸡蛋在 3 个记录日里出现/);
  assert.equal(buildDietInsight(today, periods.slice(0, 1), indexed), null);
});

test('晚补记录和更正能刷新洞察，保留按日明细与聊天来源', async () => {
  const fm = mockFm({
    'diet/2026-12-03.md': diet('鸡蛋、燕麦'),
    'diet/2026-12-02.md': diet('鸡蛋、牛奶')
  });
  const insight = await loadDietInsight(fm, today);
  const cards = buildHealthFeed({
    today, dietInsight: insight, calories: [{ date: today, total: 1000 }]
  });
  assert.deepEqual(cards.map(card => card.kind), ['diet', 'diet-variety']);
  const ref = healthReference(cards[1]);
  await fm.writeFile('diet/2026-12-02.md', diet('鸡蛋、橙子、玉米'));
  const next = await resolveHealthReference(ref, { fm, today });
  assert.equal(next.facts.distinctFoodNames, 4);
  assert.match(next.evidence[2], /橙子、玉米/);
  assert.deepEqual(next.paths, ['diet/2026-12-03.md', 'diet/2026-12-02.md']);
  await fm.deleteFile('diet/2026-12-02.md');
  assert.equal(await resolveHealthReference(ref, { fm, today }), null);
});
