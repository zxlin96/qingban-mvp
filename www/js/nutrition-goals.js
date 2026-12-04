import { BODY_HISTORY_KEY, BODY_METRICS_KEY, bodyMetricReadings, bodyReportSource, estimateRestingCalories, readBodyMeasurements, validBmr } from './body-measurements.js';
import { estimateCalorieActivity, estimateCalorieDeficit, EXERCISE_HISTORY_PATH, recentCalorieDietPaths } from './calorie-planning.js';
import { moveDate } from './index-manager.js';
import { StatsManager } from './stats-manager.js';

export const NUTRITION_GOAL_HISTORY_PATH = '.meta/nutrition-goals.json';
export const CALORIE_PLAN_PATH = '.meta/calorie-plan.json';
const manualMetricsPath = '.meta/metrics-manual.json';
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
export const CALORIE_ACTIVITY = {
  light: { factor: 1.4, label: '日常以久坐为主' },
  moderate: { factor: 1.6, label: '日常走动或规律轻量运动' },
  active: { factor: 1.8, label: '日常走动多或规律中等强度运动' }
};
export const MAX_CALORIE_DEFICIT = 500;
const MIN_AUTO_GOAL = 1200;

export function readNutritionGoals(bodyMetrics) {
  const lines = typeof bodyMetrics === 'string' ? bodyMetrics.split(/\r?\n/) : [];
  const start = lines.findIndex(line => /^#{2,3}\s+营养目标\s*$/.test(line));
  const goals = {};
  if (start < 0) return goals;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3}\s+/.test(line)) break;
    const match = line.replace(/\*\*/g, '').match(
      /^\s*(?:[-*]\s+)?(?:每日|每天)?\s*(?:目标)?(热量|目标摄入|蛋白质|碳水(?:化合物)?|脂肪|膳食纤维)(?:目标)?\s*[:：]\s*[~≈约]?\s*(\d+(?:\.\d+)?)\s*(?:[-~～–—至]\s*(\d+(?:\.\d+)?)\s*)?(kcal|千卡|大卡|g|克)?(?:\s*\/\s*天)?\s*$/i
    );
    if (!match) continue;
    const [, label, low, high = low, unit] = match;
    const key = { 蛋白质: 'protein', 碳水: 'carbs', 碳水化合物: 'carbs', 脂肪: 'fat', 膳食纤维: 'fiber' }[label] || 'total';
    if (unit && /^(?:g|克)$/i.test(unit) === (key === 'total')) continue;
    const min = Number(low), max = Number(high);
    if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min) goals[key] = { min, max };
  }
  return goals;
}

export function readNutritionGoalHistory(raw) {
  if (!raw) return [];
  const list = JSON.parse(raw);
  if (!Array.isArray(list)) throw new Error('营养目标历史格式无效');
  return list.filter(entry => datePattern.test(entry?.date) && entry.goals && typeof entry.goals === 'object')
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function goalsForDate(date, today, activeGoals, history = []) {
  return date === today ? activeGoals : history.findLast(entry => entry.date <= date)?.goals ?? {};
}

export function calorieBasisForDate(date, history) {
  return history.findLast(entry => entry.date <= date)?.basis ?? null;
}

function readJson(raw) {
  try { return JSON.parse(raw) ?? {}; } catch { return {}; }
}

const validActivity = activity => Object.hasOwn(CALORIE_ACTIVITY, activity);
const validDeficit = deficit => Number.isInteger(deficit) && deficit >= 0 && deficit <= MAX_CALORIE_DEFICIT;

function normalizeCaloriePlan(plan) {
  return { enabled: plan.enabled !== false,
    ...(validActivity(plan.activity) && { activity: plan.activity }),
    ...(validDeficit(plan.deficit) && { deficit: plan.deficit }) };
}

export async function saveCaloriePlan(fm, plan) {
  if (plan.deficit != null && !validDeficit(plan.deficit)) throw new Error(`手动缺口需为 0–${MAX_CALORIE_DEFICIT} 千卡之间的整数`);
  if (plan.activity && !validActivity(plan.activity)) throw new Error('活动量选项无效');
  await fm.writeFile(CALORIE_PLAN_PATH, JSON.stringify(normalizeCaloriePlan(plan)));
}

function activeCalorieEstimate(files, date, plan, previous) {
  if (!plan.enabled) return null;
  const profile = (files['PROFILE.md'] || '').replace(/\*\*/g, '');
  const age = Number(/年龄\s*[：:]\s*(\d{1,3})(?!\d)/.exec(profile)?.[1]);
  if (!(age >= 18 && age <= 120)) return null;
  const height = Number(/身高\s*[：:]\s*(\d{2,3}(?:\.\d+)?)\s*cm/i.exec(profile)?.[1]);
  const sex = /性别\s*[：:]\s*(男|女)/.exec(profile)?.[1];
  const body = files[BODY_METRICS_KEY];
  let measurements;
  try { measurements = readBodyMeasurements(files[BODY_HISTORY_KEY], body); } catch { measurements = []; }
  const reports = measurements.filter(row => row.date >= moveDate(date, -29) && row.date <= date)
    .sort((a, b) => b.date.localeCompare(a.date) || (b.measuredAt || '').localeCompare(a.measuredAt || ''))
    .flatMap(row => bodyMetricReadings(row, 'bmrKcal').filter(reading => reading.source !== 'legacy')
      .map(({ value, source }) => ({ date: row.date, value, source: source === 'report' ? row.report?.source || 'report' : source })));
  const report = reports[0];
  const manualDeficit = validDeficit(plan.deficit);
  const goalWeight = Number(/^\s*(?:-\s*)?目标体重\s*[：:]\s*(\d+(?:\.\d+)?)\s*(?:kg|公斤|千克)?\s*$/mi.exec(profile)?.[1]);
  const goalDate = moveDate(/目标日期\s*[：:]\s*(\d{4}-\d{2}-\d{2})/.exec(profile)?.[1], 0);
  const input = { age, height: height || null, sex: sex || null, activityOverride: plan.activity ?? null,
    deficitOverride: manualDeficit ? plan.deficit : null,
    ...(manualDeficit ? {} : { goalWeight, goalDate }) };
  const source = report?.source ?? 'formula';
  const dailyReports = new Map();
  for (const row of reports) {
    if (row.source === source && row.date >= moveDate(report.date, -6) && !dailyReports.has(row.date)) dailyReports.set(row.date, row.value);
  }
  const manual = readJson(files[manualMetricsPath]);
  const weights = StatsManager.mergeWeights(body, measurements, manual, date)
    .filter(row => row.date >= moveDate(date, -29) && row.date <= date);
  const lastWeight = weights.at(-1);
  const weight = lastWeight ? StatsManager.median(weights.filter(row => row.date >= moveDate(lastWeight.date, -6)).map(row => row.weight)) : null;
  const knownHeight = height >= 90 && height <= 250;
  const formulaAvailable = sex && knownHeight && weight !== null;
  if (!report && !formulaAvailable) return null;
  if (!manualDeficit && (!knownHeight || weight === null || !(goalWeight > 0) || goalWeight > 500
      || goalWeight / (height / 100) ** 2 < 18.5)) return null;
  if (plan.deficit > 0 && knownHeight && weight !== null && weight / (height / 100) ** 2 < 18.5) return null;
  if (previous?.source === source && moveDate(previous.revisedAt, 7) > date
      && Object.keys(input).every(key => previous[key] === input[key])) return previous;
  const bmr = report ? Math.round(StatsManager.median([...dailyReports.values()]))
    : estimateRestingCalories(weight, height, age, sex === '男');
  const observedActivity = plan.activity ? null : estimateCalorieActivity(readJson(files[EXERCISE_HISTORY_PATH]), date);
  const activity = plan.activity ?? observedActivity.activity;
  const maintenance = Math.round(bmr * CALORIE_ACTIVITY[activity].factor);
  // 自动缺口同时受计划上限、维持估算和摄入保底约束，按 50 千卡取整。
  const maxDeficit = Math.max(0, Math.floor(Math.min(MAX_CALORIE_DEFICIT, maintenance * 0.18, maintenance - MIN_AUTO_GOAL) / 50) * 50);
  const choice = manualDeficit ? { deficit: plan.deficit }
    : estimateCalorieDeficit({ today: date, weight, goalWeight, goalDate, weights, files, manual, previous, maxDeficit });
  if (!validBmr(bmr) || maintenance - choice.deficit < MIN_AUTO_GOAL) return null;
  const target = Math.round((maintenance - choice.deficit) / 50) * 50;
  return { source, bmr, maintenance, target, inputDate: report?.date ?? lastWeight.date, revisedAt: date, ...input,
    ...choice, activity, deficitMode: manualDeficit ? 'manual' : 'auto',
    ...(observedActivity && { exerciseDays: observedActivity.exerciseDays }) };
}

function sameGoals(a, b) {
  return Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(key => a[key].min === b[key]?.min && a[key].max === b[key]?.max);
}

export async function saveNutritionGoalSnapshot(fm, date) {
  if (!moveDate(date, 0)) throw new Error('热量目标的记账日无效');
  let state;
  const paths = [BODY_METRICS_KEY, NUTRITION_GOAL_HISTORY_PATH, CALORIE_PLAN_PATH, BODY_HISTORY_KEY, 'PROFILE.md', manualMetricsPath,
    EXERCISE_HISTORY_PATH, ...recentCalorieDietPaths(date)];
  await fm.updateFiles(paths, files => {
    const goals = readNutritionGoals(files[BODY_METRICS_KEY]);
    const history = readNutritionGoalHistory(files[NUTRITION_GOAL_HISTORY_PATH]);
    const plan = normalizeCaloriePlan(readJson(files[CALORIE_PLAN_PATH]));
    const previous = history.findLast(entry => entry.date <= date);
    const basis = goals.total ? null : activeCalorieEstimate(files, date, plan, previous?.basis);
    if (basis) goals.total = { min: basis.target, max: basis.target };
    state = { goals, history, plan };
    if (sameGoals(previous?.goals ?? {}, goals) && JSON.stringify(previous?.basis ?? null) === JSON.stringify(basis)) return {};
    state.history = [...history.filter(entry => entry.date !== date), { date, goals, ...(basis && { basis }) }]
      .sort((a, b) => a.date.localeCompare(b.date));
    return { [NUTRITION_GOAL_HISTORY_PATH]: JSON.stringify(state.history) };
  });
  return state;
}

export async function loadNutritionGoalState(fm, today) {
  try { return await saveNutritionGoalSnapshot(fm, today); }
  catch {
    const goals = await fm.readFile(BODY_METRICS_KEY).then(readNutritionGoals).catch(() => ({}));
    const history = await fm.readFile(NUTRITION_GOAL_HISTORY_PATH).then(readNutritionGoalHistory).catch(() => []);
    return { goals, history, plan: {} };
  }
}

export function calorieBasisLines(basis) {
  if (!basis || !validBmr(basis.bmr) || !Number.isFinite(basis.maintenance) || !validActivity(basis.activity)
      || !validDeficit(basis.deficit)) return [];
  const source = basis.source === 'formula' ? '轻伴按近期体重和档案估算' :
    basis.source === 'bluetooth' ? '蓝牙体脂秤估算' : bodyReportSource(basis.source) + '估算';
  const activity = Number.isInteger(basis.exerciseDays) ? `近两周有 ${basis.exerciseDays} 天运动时长记录 · ${basis.activity === 'moderate' ? '按规律运动估算' : '暂按低活动量估算'}`
    : CALORIE_ACTIVITY[basis.activity].label;
  const lines = [`基础代谢约 ${basis.bmr} 千卡 · ${source}${moveDate(basis.inputDate, 0) ? ' · ' + basis.inputDate : ''}`,
    `活动量 · ${activity}`, `估算维持热量 ${basis.maintenance} 千卡`,
    `${basis.deficitMode === 'auto' ? '自动' : '计划'}缺口 ${basis.deficit} 千卡 · 目标按 50 千卡取整`];
  if (basis.deficitMode !== 'auto') return lines;
  if (Number.isFinite(basis.goalWeight)) lines.push(`档案目标 ${basis.goalWeight} kg${moveDate(basis.goalDate, 0) ? ' · ' + basis.goalDate : ''}`);
  if (Number.isInteger(basis.mealDays)) lines.push(`近 7 个已结束的记账日有 ${basis.mealDays} 天记录了三餐和热量汇总`);
  if (Number.isFinite(basis.recordedMedian)) lines.push(`这些天已记录摄入的中位数约 ${Math.round(basis.recordedMedian)} 千卡`);
  if (basis.weightLoss === 0) lines.push('两段体重中位数对比 · 近一周持平');
  else if (Number.isFinite(basis.weightLoss)) lines.push(`两段体重中位数对比 · 近一周${basis.weightLoss > 0 ? '下降' : '上升'} ${Math.abs(basis.weightLoss)} kg`);
  const note = {
    goal: '按目标节奏估算起始缺口', limited: '近期记录不足，先用较温和的起始缺口',
    steady: '按近期记录复核，避免因单日波动加大缺口', adjusted: '近期记录接近原计划，按较慢的体重变化小幅调整',
    faster: '近期体重下降较快，已调低缺口', maintenance: '当前体重已到或低于档案目标，按维持估算'
  }[basis.decision];
  if (typeof note === 'string') lines.push(note);
  return lines;
}

export function weeklyCalorieTargets(rows, today, goals, history) {
  const lines = [];
  for (const row of rows) {
    if (!Number.isFinite(row.total)) continue;
    const target = goalsForDate(row.date, today, goals, history).total;
    if (!target) continue;
    const basis = calorieBasisForDate(row.date, history);
    const range = target.min === target.max ? target.min : `${target.min}–${target.max}`;
    lines.push(`- ${row.date} 已记录 ${row.total} 千卡 · 当日${basis ? '估算' : ''}目标 ${range} 千卡`);
  }
  return lines.length ? lines.join('\n') : '本周期的饮食记录未匹配到生效的热量目标。';
}
