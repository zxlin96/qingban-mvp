import { test } from 'node:test';
import assert from 'node:assert/strict';
import { StatsManager } from '../js/stats-manager.js';
import { buildHealthFeed, healthReference, loadHealthData, resolveHealthReference } from '../js/health-feed.js';
import { renderHealthCard } from '../js/health-view.js';
import { readNutritionGoals } from '../js/nutrition-progress.js';
import { mockFm } from './helpers.mjs';

const today = '2026-12-03';
const yesterday = '2026-12-02';
const dietPath = 'diet/2026-12-03.md';
const dateAt = days => StatsManager._shiftDate(today, days);
const exerciseHistory = rows => ({ getRecentRecords: async () => rows });
const session = (id, date, reps, loadKg, name = '深蹲', time = '18:00') => ({
  id, date, time, exercises: [{ name, sets: [{ reps, loadKg }] }], durationMin: null
});

test('称重自动选数字、点图和折线，超过七天的间隔保留断线', () => {
  const points = [dateAt(-15), dateAt(-2), today].map((date, index) => ({ date, weight: 81 - index }));
  for (const [count, type] of [[1, 'value'], [2, 'points'], [3, 'line']]) {
    const card = buildHealthFeed({ today, weights: points.slice(-count) })[0];
    assert.equal(card.chart.type, type);
    if (type === 'line') {
      const html = renderHealthCard(card, today);
      assert.equal((html.match(/<polyline/g) ?? []).length, 1);
      assert.equal((html.match(/data-chart-reading=/g) ?? []).length, 3);
    }
  }
  const weights = Array.from({ length: 7 }, (_, index) => ({ date: dateAt(index - 7), weight: 80 }));
  const card = buildHealthFeed({ today, weights: [...weights, { date: today, weight: 80.6 }] })[0];
  assert.equal(card.facts.baselineKg, 80);
  assert.equal(card.facts.baselineDays, 7);
  assert.match(card.title, /上升了 0\.6 公斤/);
});

test('营养选图支持目标区间、圆环、分段构成，缺项显示未记录', () => {
  const day = { date: today, total: 2200, protein: 60, carbs: 80, fat: 20, meals: ['午餐'] };
  const single = readNutritionGoals('## 营养目标\n- 每日热量: 2000 kcal');
  const range = readNutritionGoals('## 营养目标\n- 每日热量: 1900–2100 kcal\n- 蛋白质: 80～100 克\n- 脂肪: 待计算');
  assert.deepEqual(range, { total: { min: 1900, max: 2100 }, protein: { min: 80, max: 100 } });
  const choose = (rows, goals) => buildHealthFeed({ today, calories: rows, goals })[0];
  assert.match(renderHealthCard(choose([day], single), today), /超出目标 200 千卡/);
  assert.equal(choose([day], range).chart.type, 'goals');
  assert.equal(choose([{ ...day, date: yesterday }], single).chart.type, 'composition');
  const missing = choose([{ ...day, protein: null }], {});
  assert.equal(missing.chart.type, 'nutritionValues');
  assert.match(renderHealthCard(missing, today), /蛋白质<\/dt>\s*<dd>未记录/);
});

test('近 30 天按记账日筛选，跨年只回填日期范围内的卡片', () => {
  const now = '2027-01-01';
  const dates = ['2026-12-02', '2026-12-03', '2026-12-31', '2027-01-01', '2027-01-02'];
  const cards = buildHealthFeed({ today: now, calories: dates.map(date => ({ date, total: 1000 })) });
  assert.deepEqual(cards.map(card => card.date), dates.slice(1, -1).reverse());
});

test('训练比较选择最近一次可比训练和最高共同负重', async () => {
  const old = session('old', dateAt(-25), 4, 40);
  const previous = session('previous', dateAt(-9), 8, 40);
  const unrelatedLoad = session('heavy', dateAt(-3), 6, 50);
  const latest = session('latest', today, 10, 40);
  latest.exercises[0].sets.push({ reps: 12, loadKg: 20 });
  const data = [old, previous, unrelatedLoad, latest];
  const card = buildHealthFeed({ today, exercises: data })[0];
  assert.equal(card.chart.type, 'comparison');
  assert.equal(card.reference.priorId, 'previous');
  assert.equal(card.facts.changeReps, 2);
  assert.equal(card.facts.loadKg, 40);
  assert.match(renderHealthCard(card, today), /深蹲同负重多做了 2 次/);
  latest.exercises[0].sets[0].reps = 7;
  const exercise = exerciseHistory(data);
  assert.equal((await resolveHealthReference(healthReference(card), { exercise, today })).facts.changeReps, -1);
  data.splice(data.indexOf(previous), 1);
  assert.equal(await resolveHealthReference(healthReference(card), { exercise, today }), null);
});

test('训练样本不够或负重缺失时用周柱图，时长与次数的选择对应记录覆盖', () => {
  const recent = [session('a', today, 10, null), session('b', yesterday, 8, null)];
  let card = buildHealthFeed({ today, exercises: recent })[0];
  assert.equal(card.chart.metric, 'count');
  assert.equal(card.facts.count, 2);
  recent[1].durationMin = 32;
  card = buildHealthFeed({ today, exercises: recent })[0];
  assert.equal(card.chart.metric, 'min');
  assert.equal(card.facts.minutes, 32);
  assert.match(renderHealthCard(card, today), /时长未记录/);
});

test('周报和饮食依据保留真实值及各自有效天数', async () => {
  const fm = mockFm({
    [dietPath]: '## 晚餐\n- 估算热量: 700 kcal\n## 当日汇总\n- 总估算热量: 700 kcal\n- 总蛋白质: 60g',
    'diet/2026-12-02.md': '## 午餐\n- 估算热量: 520 kcal\n## 当日汇总\n- 总估算热量: 520 kcal\n- 总碳水: 120g',
    '.meta/metrics-manual.json': JSON.stringify({ [today]: { total: 1350, meals: [{ name: '晚餐' }] } })
  });
  const stats = new StatsManager(fm);
  const daily = await stats.getDailyStats();
  const current = daily.calories.at(-1);
  assert.equal(current.total, 700);
  assert.equal(current.carbs, null);
  const report = StatsManager.buildWeeklyDataSection([], daily.calories, '', today);
  assert.match(report, /蛋白质日均约 60g · 有记录 1\/7 天/);
  assert.match(report, /碳水日均约 120g · 有记录 1\/7 天/);
  assert.match(report, /脂肪未记录/);
  const ref = { kind: 'diet', date: today };
  assert.equal((await resolveHealthReference(ref, { stats, fm, today })).facts.estimatedIntake.total, 700);
  await fm.writeFile(dietPath, '## 当日汇总\n- 总估算热量: 640 kcal');
  assert.equal((await resolveHealthReference(ref, { stats, fm, today })).facts.estimatedIntake.total, 640);
});

test('体重读取失败不影响饮食与训练卡片', async () => {
  const fm = mockFm({ [dietPath]: '## 当日汇总\n- 总估算热量: 700 kcal' });
  const read = fm.readFile;
  fm.readFile = async path => {
    if (path === 'BODY_METRICS.md') throw new Error('测试读取失败');
    return read(path);
  };
  const data = await loadHealthData(new StatsManager(fm), exerciseHistory([session('a', today, 8, 20)]), fm, today);
  assert.ok(data.errors.weight);
  assert.equal(data.errors.diet, undefined);
  assert.deepEqual(buildHealthFeed(data).map(card => card.kind), ['activity', 'diet']);
});
