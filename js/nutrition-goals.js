import { BODY_HISTORY_KEY, BODY_METRICS_KEY, bodyMetricReadings, bodyReportSource, estimateRestingCalories, readBodyMeasurements, validBmr } from './body-measurements.js';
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

function validPlan(plan) {
  return Object.hasOwn(CALORIE_ACTIVITY, plan?.activity) && Number.isInteger(plan.deficit)
    && plan.deficit >= 0 && plan.deficit <= MAX_CALORIE_DEFICIT;
}

export async function saveCaloriePlan(fm, plan) {
  if (plan.enabled && !validPlan(plan)) throw new Error(`请选择活动量并填写 0–${MAX_CALORIE_DEFICIT} 千卡的计划缺口`);
  const values = validPlan(plan) ? { activity: plan.activity, deficit: plan.deficit } : {};
  await fm.writeFile(CALORIE_PLAN_PATH, JSON.stringify({ enabled: plan.enabled === true, ...values }));
}

function activeCalorieEstimate(files, date, plan, previous) {
  if (!plan.enabled || !validPlan(plan)) return null;
  const profile = files['PROFILE.md'] || '';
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
  const input = { age, height: height || null, sex: sex || null, activity: plan.activity, deficit: plan.deficit };
  const source = report?.source ?? 'formula';
  const dailyReports = new Map();
  for (const row of reports) {
    if (row.source === source && row.date >= moveDate(report.date, -6) && !dailyReports.has(row.date)) dailyReports.set(row.date, row.value);
  }
  const weights = StatsManager.mergeWeights(body, measurements, readJson(files[manualMetricsPath]), date)
    .filter(row => row.date >= moveDate(date, -29) && row.date <= date);
  const lastWeight = weights.at(-1);
  const weight = lastWeight ? StatsManager.median(weights.filter(row => row.date >= moveDate(lastWeight.date, -6)).map(row => row.weight)) : null;
  const knownHeight = height >= 90 && height <= 250;
  const formulaAvailable = sex && knownHeight && weight !== null;
  if (!report && !formulaAvailable) return null;
  if (plan.deficit > 0 && knownHeight && weight !== null && weight / (height / 100) ** 2 < 18.5) return null;
  if (previous?.source === source && moveDate(previous.revisedAt, 7) > date
      && Object.keys(input).every(key => previous[key] === input[key])) return previous;
  const bmr = report ? Math.round(StatsManager.median([...dailyReports.values()]))
    : estimateRestingCalories(weight, height, age, sex === '男');
  const maintenance = Math.round(bmr * CALORIE_ACTIVITY[plan.activity].factor);
  const target = Math.round((maintenance - plan.deficit) / 50) * 50;
  if (!validBmr(bmr) || maintenance - plan.deficit < MIN_AUTO_GOAL) return null;
  return { source, bmr, maintenance, target, inputDate: report?.date ?? lastWeight.date, revisedAt: date, ...input };
}

function sameGoals(a, b) {
  return Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(key => a[key].min === b[key]?.min && a[key].max === b[key]?.max);
}

export async function saveNutritionGoalSnapshot(fm, date) {
  let state;
  const paths = [BODY_METRICS_KEY, NUTRITION_GOAL_HISTORY_PATH, CALORIE_PLAN_PATH, BODY_HISTORY_KEY, 'PROFILE.md', manualMetricsPath];
  await fm.updateFiles(paths, files => {
    const goals = readNutritionGoals(files[BODY_METRICS_KEY]);
    const history = readNutritionGoalHistory(files[NUTRITION_GOAL_HISTORY_PATH]);
    const plan = readJson(files[CALORIE_PLAN_PATH]);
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
  if (!basis || !validBmr(basis.bmr) || !Number.isFinite(basis.maintenance) || !validPlan(basis)) return [];
  const source = basis.source === 'formula' ? '轻伴按近期体重和档案估算' :
    basis.source === 'bluetooth' ? '蓝牙体脂秤估算' : bodyReportSource(basis.source) + '估算';
  return [`基础代谢约 ${basis.bmr} 千卡 · ${source}${moveDate(basis.inputDate, 0) ? ' · ' + basis.inputDate : ''}`,
    `活动量 · ${CALORIE_ACTIVITY[basis.activity].label}`, `估算维持热量 ${basis.maintenance} 千卡`,
    `计划缺口 ${basis.deficit} 千卡 · 目标按 50 千卡取整`];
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
