import { test } from 'node:test';
import assert from 'node:assert/strict';
import { loadFoodCatalog, lookupFood } from '../js/food-catalog.js';
import { DIET_FIBER_PATH, recordDietFiber } from '../js/diet-fiber.js';
import { buildWeeklyDietInsight, parseMealFoods, weekStart } from '../js/diet-insights.js';
import { BODY_HISTORY_KEY, readBodyMeasurements, summarizeBodyMeasurement } from '../js/body-measurements.js';
import { AfuB1, recordBodyMeasurement } from '../js/scale-manager.js';
import { goalsForDate, NUTRITION_GOAL_HISTORY_PATH, readNutritionGoalHistory, saveNutritionGoalSnapshot } from '../js/nutrition-goals.js';
import { buildHealthFeed, healthReference, loadHealthData, resolveHealthReference } from '../js/health-feed.js';
import { StatsManager } from '../js/stats-manager.js';
import { mockFm } from './helpers.mjs';

const today = '2026-12-03';
const date = '2026-12-02';
const dietPath = `diet/${date}.md`;
const exercise = { getRecentRecords: async () => [] };

test('离线食材库按相符的样品和生熟换算，保留出处与真实的零', async () => {
  const catalog = await loadFoodCatalog();
  const raw = lookupFood(catalog, { name: '西兰花', preparation: 'raw', grams: 150 });
  const cooked = lookupFood(catalog, { name: '西兰花', preparation: 'cooked', grams: 150 });
  assert.deepEqual([raw.id, raw.fiberGrams, raw.sourceVersion], ['tfda:E5800402', 4.2, '2026-10-05']);
  assert.deepEqual([cooked.id, cooked.fiberGrams, cooked.sourceVersion], ['usda:169967', 4.95, '2018-04']);
  assert.equal(lookupFood(catalog, { name: '西兰花', grams: 150 }).matched, false);
  assert.equal(lookupFood(catalog, { name: '香蕉', grams: 100 }).id, 'tfda:D08001');
  assert.equal(lookupFood(catalog, { name: '白米饭' }).fiberGrams, null);
  assert.equal(lookupFood(catalog, { name: '水煮鸡蛋', grams: 50 }).fiberGrams, 0);
});

test('纤维使用标签、数据库与粗估区间；改餐后只保留仍对应的记录', async () => {
  const original = '## 早餐\n- 食物: 麦片（80克）\n## 午餐\n- 食物: 白米饭100g、手工小饼80克\n- 明确食材: 全麦粉\n## 晚餐\n- 食物: 芋头\n## 当日汇总\n- 总估算热量: 1200 kcal';
  const fm = mockFm({ [dietPath]: original });
  const stats = new StatsManager(fm);
  const label = '每100克膳食纤维 3 克';
  const proposed = [
    { heading: '早餐', items: [{ name: '麦片', grams: 80, label_fiber_g: 3, label_text: label }] },
    { heading: '午餐', items: [{ name: '白米饭', grams: 120, estimated_min_g: 2, estimated_max_g: 3 },
      { name: '手工小饼', grams: 80, estimated_min_g: 1, estimated_max_g: 2 }] },
    { heading: '晚餐', items: [{ name: '芋头', grams: 90, label_fiber_g: 3, label_text: '膳食纤维 3 克', estimated_min_g: 1, estimated_max_g: 4 }] }
  ];
  const result = await recordDietFiber(fm, date, proposed, '麦片标签写着' + label);
  assert.deepEqual(result, { saved: 3, omitted: 1 });
  let fiber = (await stats.getCaloriesDay(date)).fiber;
  assert.deepEqual([fiber.min, fiber.max, fiber.rough, fiber.complete], [4, 5, true, false]);
  assert.deepEqual(fiber.meals.flatMap(meal => meal.items.map(item => item.source)), ['label', 'tfda', 'ai']);
  assert.equal((await stats.getDailyStats()).calories.find(row => row.date === date).fiber.min, 4);

  await fm.writeFile(dietPath, original.replace('总估算热量: 1200', '总估算热量: 1250'));
  assert.equal((await stats.getCaloriesDay(date)).fiber.min, 4);
  await fm.writeFile(dietPath, original.replace('手工小饼80克', '手工小饼40克'));
  fiber = (await stats.getCaloriesDay(date)).fiber;
  assert.deepEqual([fiber.min, fiber.max, fiber.rough, fiber.meals.length], [2.4, 2.4, false, 1]);
  await recordDietFiber(fm, date, proposed.slice(1, 2));
  assert.equal((await stats.getCaloriesDay(date)).fiber.rough, false);
  assert.ok(await fm.readFile(DIET_FIBER_PATH));
});

test('营养目标按日期生效，完整三餐合成一份营养分析', async () => {
  const fm = mockFm({ 'BODY_METRICS.md': '## 营养目标\n- 热量: 1700–2000 kcal\n- 膳食纤维: 25 克' });
  await saveNutritionGoalSnapshot(fm, date);
  await fm.writeFile('BODY_METRICS.md', '## 营养目标\n- 热量: 2200 kcal');
  await saveNutritionGoalSnapshot(fm, today);
  let history = readNutritionGoalHistory(await fm.readFile(NUTRITION_GOAL_HISTORY_PATH));
  assert.deepEqual(goalsForDate('2026-12-01', today, {}, history), {});
  assert.deepEqual(goalsForDate(date, today, {}, history).fiber, { min: 25, max: 25 });
  const calories = [{ date, total: 1400, meals: ['早餐', '午餐', '晚餐'],
    fiber: { min: 10, max: 10, complete: true, meals: [], totalMeals: 3 } }];
  let cards = buildHealthFeed({ today, calories, goalHistory: history });
  assert.equal(cards.length, 1);
  assert.match(cards[0].title, /膳食纤维低于目标下限 15 克/);
  assert.match(cards[0].description, /热量低于目标下限 300 千卡/);
  calories[0].meals.pop();
  cards = buildHealthFeed({ today, calories, goalHistory: history });
  assert.doesNotMatch(cards[0].title + cards[0].description, /低于/);

  await fm.writeFile('BODY_METRICS.md', '# 身体指标追踪');
  await saveNutritionGoalSnapshot(fm, '2026-12-04');
  history = readNutritionGoalHistory(await fm.readFile(NUTRITION_GOAL_HISTORY_PATH));
  assert.deepEqual(goalsForDate('2026-12-04', '2026-12-05', {}, history), {});
});

test('自然周重复食物组只累计一次，缺失日留空并能按同一周更新依据', async () => {
  const start = weekStart(today);
  const mondays = '## 午餐\n- 食物: 白米饭、鸡蛋、什锦便当\n- 明确食材: 胡萝卜';
  const wednesdays = '## 晚餐\n- 食物: 白米饭、香蕉';
  const fm = mockFm({ [`diet/${start}.md`]: mondays, [dietPath]: wednesdays });
  const records = [{ date: start, names: parseMealFoods(mondays) }, { date, names: parseMealFoods(wednesdays) }];
  const insight = buildWeeklyDietInsight(start, today, records, await loadFoodCatalog());
  assert.equal(start, '2026-11-30');
  assert.deepEqual(insight.chart.days.map(day => day.value), [3, null, 4, null]);
  assert.deepEqual(insight.facts.commonFoods[0], ['白米饭', 2]);
  assert.ok(insight.evidence.some(line => line.includes('什锦便当')));
  const stats = new StatsManager(fm);
  const card = buildHealthFeed(await loadHealthData(stats, exercise, fm, today)).find(item => item.kind === 'diet-variety');
  assert.equal(card.id, 'diet-variety:' + start);
  await fm.writeFile(`diet/${today}.md`, '## 午餐\n- 食物: 无糖豆浆');
  const updated = await resolveHealthReference(healthReference(card), { stats, exercise, fm, today });
  assert.equal(updated.id, card.id);
  assert.deepEqual(updated.chart.days.map(day => day.value), [3, null, 4, 5]);
});

test('体脂历史在真实保存入口去重，设备和算法隔离，旧数据作为一次证据保留', async () => {
  const fm = mockFm({ 'BODY_METRICS.md': '## 最新数据\n- 日期: 2026-11-01\n- 体脂率: 29%\n- 内脏脂肪指数: 13\n' });
  const profile = { sex: 1, age: 30, heightCm: 176 };
  const deviceId = 'AA:BB:CC:DD:EE:FF';
  const save = async (day, visceralFatIndex, device = deviceId, algorithm = 'afu-b1-v1') => {
    const now = new Date(day);
    const composition = { ...AfuB1.bodyComposition(1, 30, 176, 80, 25), visceralFatIndex };
    return recordBodyMeasurement(fm, { weightKg: 80, deviceId: device, bodyFatPercent: 25, algorithm, composition,
      timestamp: now.getTime() / 1000 }, profile, now);
  };
  await save('2026-11-20T12:00:00', 11);
  await save('2026-11-21T12:00:00', 13);
  await save('2026-11-21T14:00:00', 12);
  await save('2026-11-22T12:00:00', 14);
  await save('2026-11-29T12:00:00', 40, 'different');
  await save('2026-11-30T12:00:00', 30, deviceId, 'different-method');
  await save('2026-12-03T02:00:00', 10);
  await save('2026-12-03T02:00:00', 10);
  const raw = await fm.readFile(BODY_HISTORY_KEY);
  assert.doesNotMatch(raw, /AA:BB:CC:DD:EE:FF/);
  const rows = readBodyMeasurements(raw, await fm.readFile('BODY_METRICS.md'));
  assert.equal(rows.length, 8);
  assert.equal(rows[0].id, 'legacy:2026-11-01');
  assert.equal(rows.at(-1).date, date);
  const summary = summarizeBodyMeasurement(rows, rows.at(-1));
  assert.deepEqual([summary.previous.value, summary.baseline, summary.baselineDays], [14, 12, 3]);
  assert.deepEqual(summary.otherReadings.map(row => row.value), [30, 40]);
  const cards = buildHealthFeed({ today, bodyMeasurements: rows });
  assert.equal(cards[0].chart.type, 'bodyTrack');
  assert.match(cards[0].title, /同秤内脏脂肪指数下降 4级/);
  const resolved = await resolveHealthReference(healthReference(cards[0]), { fm, today });
  assert.equal(resolved.facts.baseline, 12);
});

test('三十天体重长线上行时同时显示三天内最近一次回落', () => {
  const dates = [-29, -23, -19, -10, -6, -1, 0];
  const values = [80, 80.1, 80.2, 80.6, 80.8, 81.3, 81];
  const weights = dates.map((offset, i) => ({ date: StatsManager._shiftDate(today, offset), weight: values[i] }));
  const [card] = buildHealthFeed({ today, weights });
  assert.match(card.title, /后半段体重较高，最近一笔回落了 0\.3 公斤/);
  assert.deepEqual(card.facts.halfMedians, [80.1, 80.9]);
  assert.equal(card.facts.measuredDays, 7);
});
