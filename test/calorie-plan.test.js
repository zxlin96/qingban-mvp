import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_HISTORY_KEY, parseBodyReportRecognition, saveBodyReport } from '../js/body-measurements.js';
import { recordBodyMeasurement } from '../js/scale-manager.js';
import { estimateCalorieActivity, EXERCISE_HISTORY_PATH } from '../js/calorie-planning.js';
import { CALORIE_PLAN_PATH, calorieBasisForDate, goalsForDate, loadNutritionGoalState, NUTRITION_GOAL_HISTORY_PATH, saveCaloriePlan, weeklyCalorieTargets } from '../js/nutrition-goals.js';
import { loadNutritionProgress, renderNutritionProgress } from '../js/nutrition-progress.js';
import { buildHealthFeed, loadHealthData } from '../js/health-feed.js';
import { StatsManager } from '../js/stats-manager.js';
import { AutoDream } from '../js/auto-dream.js';
import { LLMService } from '../js/llm-service.js';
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

test('无需配置缺口或活动量，自动目标采用档案目标与秤的基础代谢', async () => {
  const fm = mockFm({ 'PROFILE.md': profile });
  await saveBodyReport(fm, { ...bodyReport, date }, now);
  assert.equal((await loadNutritionGoalState(fm, date)).goals.total, undefined);

  await fm.writeFile('PROFILE.md', `${profile}\n- **目标体重**: 80 kg\n- 目标日期: 2027-01-15`);
  const state = await loadNutritionGoalState(fm, date);
  const basis = calorieBasisForDate(date, state.history);
  assert.deepEqual(state.plan, { enabled: true });
  assert.equal(await fm.readFile(CALORIE_PLAN_PATH), null);
  assert.deepEqual([basis.bmr, basis.activity, basis.exerciseDays, basis.deficitMode, basis.deficit, basis.decision],
    [1699, 'light', 0, 'auto', 250, 'limited']);
  assert.equal(state.goals.total.min, 2150);

  await fm.writeFile('PROFILE.md', `${profile}\n- 目标体重: 80kg\n- 目标日期: 2026-12-01`);
  assert.equal(calorieBasisForDate(date, (await loadNutritionGoalState(fm, date)).history).deficit, 200);
  await fm.writeFile('PROFILE.md', `${profile}\n- 目标体重: 86kg`);
  const maintenance = await loadNutritionGoalState(fm, date);
  assert.equal(calorieBasisForDate(date, maintenance.history).deficit, 0);
  assert.equal(maintenance.goals.total.min, 2400);

  await fm.writeFile('PROFILE.md', profile);
  await saveCaloriePlan(fm, { enabled: true, deficit: 0 });
  const manual = await loadNutritionGoalState(fm, date);
  assert.equal(calorieBasisForDate(date, manual.history).deficitMode, 'manual');
  assert.equal(manual.goals.total.min, 2400);
  await saveCaloriePlan(fm, { enabled: false });
  assert.equal((await loadNutritionGoalState(fm, date)).goals.total, undefined);
});

test('用两段完整周的运动时长判断活动量，忽略当天和没有时长的训练', async () => {
  const recentWeek = [-1, -3, -5].map(offset => ({ date: StatsManager._shiftDate(date, offset), durationMin: 40 }));
  const priorWeek = [-8, -10, -12].map(offset => ({ date: StatsManager._shiftDate(date, offset), durationMin: 40 }));
  const extra = [{ date, durationMin: 200 }, { date: '2026-11-25', durationMin: null }, { date: '2026-11-24', durationMin: 0 }];
  assert.deepEqual(estimateCalorieActivity([...recentWeek, ...extra], date), { activity: 'light', exerciseDays: 3 });
  const fm = mockFm({ 'PROFILE.md': `${profile}\n- 目标体重: 80kg`,
    [EXERCISE_HISTORY_PATH]: JSON.stringify([...recentWeek, ...priorWeek, ...extra]) });
  await saveBodyReport(fm, { ...bodyReport, date }, now);
  const basis = calorieBasisForDate(date, (await loadNutritionGoalState(fm, date)).history);
  assert.deepEqual([basis.activity, basis.exerciseDays, basis.maintenance], ['moderate', 6, 2718]);
});

test('按周复核只用完整记录小幅增加缺口，记录不足保持，下降过快则回调', async () => {
  const review = '2026-12-11';
  for (const scenario of [
    { meals: 3, weight: 86, deficit: 250, decision: 'steady' },
    { meals: 4, weight: 86, deficit: 300, decision: 'adjusted' },
    { meals: 4, weight: 84.8, deficit: 150, decision: 'faster' },
  ]) {
    const fm = mockFm({ 'PROFILE.md': `${profile}\n- 目标体重: 80 kg\n- 目标日期: 2026-12-30` });
    await saveBodyReport(fm, { ...bodyReport, date }, now);
    assert.equal(calorieBasisForDate(date, (await loadNutritionGoalState(fm, date)).history).deficit, 250);
    await fm.appendFile('BODY_METRICS.md', ['12-01', '12-02', '12-03', '12-05', '12-07', '12-09']
      .map((day, index) => `| ${day} | ${index < 3 ? 86 : scenario.weight} | - |`).join('\n'));
    const structured = { weight: null, total: 2150, meals: [
      { name: '早餐', kcal: 500 }, { name: '午餐', kcal: 800 }, { name: '晚餐', kcal: 850 },
    ] };
    for (const day of ['06', '07', '08', '09'].slice(0, scenario.meals - 1)) {
      await fm.writeFile(`diet/2026-12-${day}.md`, '## 早餐\n- 估算热量: 500 kcal\n## 午餐\n- 估算热量: 800 kcal\n## 晚餐\n- 估算热量: 850 kcal\n## 当日汇总\n- 总估算热量: 2150 kcal');
    }
    await fm.writeFile('.meta/metrics-manual.json', JSON.stringify({ '2026-12-10': structured, [review]: structured }));
    await fm.writeFile('diet/2026-12-05.md', '## 早餐\n- 估算热量: 500 kcal\n## 当日汇总\n- 总估算热量: 500 kcal');
    assert.equal(calorieBasisForDate('2026-12-10', (await loadNutritionGoalState(fm, '2026-12-10')).history).deficit, 250);
    const { history } = await loadNutritionGoalState(fm, review);
    const basis = calorieBasisForDate(review, history);
    assert.deepEqual([basis.deficit, basis.decision, basis.mealDays], [scenario.deficit, scenario.decision, scenario.meals]);
    assert.equal(calorieBasisForDate(date, history).target, 2150);
  }
});

test('聊天读取当前记账日的估算依据，应用维护缺口档案', async () => {
  const fm = mockFm({ 'PROFILE.md': `${profile}\n- 目标体重: 80 kg` });
  await saveBodyReport(fm, { ...bodyReport, date }, now);
  const service = new LLMService(fm, null, null);
  const invoke = (name, path, content) => service.executeTool({ id: 'test', function: { name,
    arguments: JSON.stringify({ path, content }) } }, { currentDate: date });
  assert.equal(await fm.readFile(NUTRITION_GOAL_HISTORY_PATH), null);
  const result = await invoke('read_file', NUTRITION_GOAL_HISTORY_PATH);
  assert.match(result.content, /"deficit":200/);
  assert.match((await invoke('write_file', CALORIE_PLAN_PATH, '{}')).content, /由应用维护/);
  assert.match((await invoke('append_file', NUTRITION_GOAL_HISTORY_PATH, '{}')).content, /由应用维护/);
  assert.equal(await fm.readFile(CALORIE_PLAN_PATH), null);
  assert.equal(JSON.parse(await fm.readFile(NUTRITION_GOAL_HISTORY_PATH))[0].basis.deficit, 200);
});
