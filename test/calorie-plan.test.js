import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_HISTORY_KEY, parseBodyReportRecognition, saveBodyReport } from '../js/body-measurements.js';
import { recordBodyMeasurement } from '../js/scale-manager.js';
import { calorieBasisForDate, goalsForDate, loadNutritionGoalState, saveCaloriePlan, weeklyCalorieTargets } from '../js/nutrition-goals.js';
import { loadNutritionProgress, renderNutritionProgress } from '../js/nutrition-progress.js';
import { buildHealthFeed, loadHealthData } from '../js/health-feed.js';
import { StatsManager } from '../js/stats-manager.js';
import { AutoDream } from '../js/auto-dream.js';
import { installWindowStub, mockFm } from './helpers.mjs';

const date = '2026-12-04';
const now = new Date(`${date}T10:00:00`);
const profile = '- 性别: 男\n- 年龄: 30\n- 身高: 175cm';
const payload = '[[body-report]]{"weightKg":85.95,"bmrKcal":1699.0,"date":null,"time":"07:22","reportSource":"afu-welland"}';
const [bodyReport] = parseBodyReportRecognition(payload).reports;
installWindowStub();

test('报告识别保留测量值与可空日期，明确确认并拒绝未来记录', async () => {
  const fm = mockFm();
  const parsed = parseBodyReportRecognition(`${payload}\n\n1. 苹果｜1个`);
  assert.deepEqual(parsed.reports, [{ weightKg: 85.95, bmrKcal: 1699, date: '', time: '07:22', reportSource: 'afu-welland' }]);
  assert.equal(parsed.text, '1. 苹果｜1个');
  assert.equal(parseBodyReportRecognition('[[body-report]]unreadable').hasBodyReport, true);
  await assert.rejects(saveBodyReport(fm, bodyReport, now), /核对测量日期/);
  await assert.rejects(saveBodyReport(fm, { ...bodyReport, date, time: '12:00' }, now), /核对测量日期/);
  assert.equal(await fm.readFile(BODY_HISTORY_KEY), null);
  await saveBodyReport(fm, { ...bodyReport, date }, now);
  await saveBodyReport(fm, { ...bodyReport, date, bmrKcal: null }, now);
  const [row] = JSON.parse(await fm.readFile(BODY_HISTORY_KEY));
  assert.equal(row.metrics.bmrKcal.report, 1699);
  assert.equal(row.metrics.weightKg.report, 85.95);
  assert.equal(JSON.parse(await fm.readFile(BODY_HISTORY_KEY)).length, 1);
});

test('同一笔报告在蓝牙前后确认均合并并按原精度进趋势', async () => {
  for (const reportFirst of [false, true]) {
    const fm = mockFm();
    const save = () => saveBodyReport(fm, { ...bodyReport, date }, now);
    const at = new Date(`${date}T07:22:19`);
    if (reportFirst) await save();
    await recordBodyMeasurement(fm, { weightKg: 85.97, timestamp: at.getTime() / 1000, deviceId: 'test', algorithm: 'welland' },
      { sex: 1, heightCm: 175, age: 30 }, now);
    if (!reportFirst) await save();
    const rows = JSON.parse(await fm.readFile(BODY_HISTORY_KEY));
    assert.equal(rows.length, 1);
    assert.equal(rows[0].metrics.bmrKcal.report, 1699);
    assert.equal(rows[0].report.source, 'afu-welland');
    assert.deepEqual((await new StatsManager(fm).getDailyStats()).weights.find(row => row.date === date),
      { date, weight: 85.95, source: BODY_HISTORY_KEY });
  }
});

test('蓝牙称重提供基础代谢时保留原值和来源', async () => {
  const fm = mockFm({ 'PROFILE.md': profile });
  await recordBodyMeasurement(fm, { weightKg: 85.95, deviceId: 'test', algorithm: 'test-v1', bmrKcal: 1699 },
    { sex: 1, heightCm: 175, age: 30 }, now);
  await saveCaloriePlan(fm, { enabled: true, activity: 'light', deficit: 0 });
  const state = await loadNutritionGoalState(fm, date);
  const basis = calorieBasisForDate(date, state.history);
  assert.deepEqual([basis.source, basis.bmr], ['bluetooth', 1699]);
  assert.match(await fm.readFile('BODY_METRICS.md'), /~1699 kcal（蓝牙体脂秤估算）/);
});

test('截图目标沿用一周，手动目标优先，聊天、健康与周报使用日期快照', async () => {
  const prior = '2026-12-03';
  const next = '2026-12-05';
  const path = `diet/${date}.md`;
  const fm = mockFm({ 'PROFILE.md': profile, [path]: '## 当日汇总\n- 总估算热量: 409 kcal' });
  const stats = new StatsManager(fm);
  await saveBodyReport(fm, { ...bodyReport, date }, now);
  await saveCaloriePlan(fm, { enabled: true, activity: 'moderate', deficit: 300 });
  const state = await loadNutritionGoalState(fm, date);
  assert.equal(state.goals.total.min, 2400);
  assert.equal(calorieBasisForDate(date, state.history).bmr, 1699);
  assert.deepEqual(goalsForDate(prior, date, state.goals, state.history), {});
  const [snapshot] = await loadNutritionProgress([{ tool: 'write_file', args: { path }, result: `Written 140 chars to ${path}` }],
    fm, { getDaySummary: async () => ({ count: 0, totalKcal: 0 }) }, date);
  assert.equal(snapshot.goal, 2400);
  assert.match(renderNutritionProgress([snapshot]), /估算目标 .*2,400 千卡.*基础代谢约 1699 千卡/s);
  const health = await loadHealthData(stats, { getRecentRecords: async () => [] }, fm, date);
  assert.equal(buildHealthFeed(health).find(card => card.kind === 'diet').facts.goals.total.min, 2400);

  await saveBodyReport(fm, { ...bodyReport, date: next, bmrKcal: 1799 }, new Date(`${next}T10:00:00`));
  assert.equal((await loadNutritionGoalState(fm, next)).goals.total.min, 2400);
  assert.equal((await loadNutritionGoalState(fm, '2026-12-11')).goals.total.min, 2500);
  await fm.writeFile('BODY_METRICS.md', '## 营养目标\n- 每日热量: 2100 kcal');
  const manual = await loadNutritionGoalState(fm, next);
  assert.equal(manual.goals.total.min, 2100);
  assert.equal(calorieBasisForDate(next, manual.history), null);
  assert.match(weeklyCalorieTargets([{ date, total: 409 }, { date: next, total: 630 }], next, manual.goals, manual.history),
    /409 千卡 · 当日估算目标 2400 千卡.*630 千卡 · 当日目标 2100 千卡/s);
  const weekly = await new AutoDream(fm, null, null).generateWeeklyReport(date);
  assert.match(await fm.readFile(weekly.path), /当日估算目标 2400 千卡/);
});

test('报告缺基础代谢时用档案与近期称重估算，缺有效输入不产生目标', async () => {
  const fm = mockFm({ 'PROFILE.md': profile, 'BODY_METRICS.md': '## 体重趋势\n| 12-02 | 85.5 | - |\n| 12-03 | 86 | - |' });
  await saveCaloriePlan(fm, { enabled: true, activity: 'light', deficit: 300 });
  await saveBodyReport(fm, { ...bodyReport, date, bmrKcal: null }, now);
  const state = await loadNutritionGoalState(fm, date);
  assert.equal(state.goals.total.min, 2250);
  assert.equal(calorieBasisForDate(date, state.history).source, 'formula');
  assert.equal(calorieBasisForDate(date, state.history).bmr, 1808);
  await fm.writeFile('PROFILE.md', '- 年龄: 16');
  assert.equal((await loadNutritionGoalState(fm, '2026-12-05')).goals.total, undefined);
  assert.equal((await loadNutritionGoalState(fm, '2026-12-05')).history[0].goals.total.min, 2250);
});
