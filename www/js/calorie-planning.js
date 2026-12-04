import { moveDate } from './index-manager.js';
import { StatsManager } from './stats-manager.js';

export const EXERCISE_HISTORY_PATH = '.meta/exercise-records.json';
const daysBetween = (start, end) => (Date.parse(end) - Date.parse(start)) / 86400000;
const MAIN_MEALS = [/早餐|早饭/, /午餐|午饭/, /晚餐|晚饭/];

export function recentCalorieDietPaths(today) {
  return Array.from({ length: 7 }, (_, index) => `diet/${moveDate(today, index - 7)}.md`);
}

export function estimateCalorieActivity(records, today) {
  const weeks = [new Map(), new Map()];
  for (const row of Array.isArray(records) ? records : []) {
    if (!row || !Number.isFinite(row.durationMin) || row.durationMin <= 0) continue;
    if (!moveDate(row.date, 0)) continue;
    const age = daysBetween(row.date, today);
    if (!(age >= 1 && age <= 14)) continue;
    const days = weeks[age <= 7 ? 0 : 1];
    days.set(row.date, (days.get(row.date) ?? 0) + row.durationMin);
  }
  const minutes = weeks.map(days => [...days.values()].reduce((sum, value) => sum + value, 0));
  const exerciseDays = weeks.reduce((sum, week) => sum + week.size, 0);
  // 两个完整周都有规律的运动记录，才上调低活动量的起始估算。
  const steady = weeks.every((days, index) => days.size >= 3 && minutes[index] >= 90);
  return { activity: steady ? 'moderate' : 'light', exerciseDays };
}

function recentFoodEvidence(files, manual, today) {
  const totals = [];
  for (const path of recentCalorieDietPaths(today)) {
    const parsed = StatsManager.parseDietMd(files[path], { includeSummary: true });
    const day = StatsManager.mergeCaloriesDay(parsed, manual[path.slice(5, 15)]);
    if (!(day?.total > 0) || !MAIN_MEALS.every(pattern => day.meals.some(meal => pattern.test(meal)))) continue;
    totals.push(day.total);
  }
  return { mealDays: totals.length, recordedMedian: totals.length >= 4 ? StatsManager.median(totals) : null };
}

function recentWeightLoss(weights, today) {
  const later = [];
  const earlier = [];
  for (const row of weights) {
    const age = daysBetween(row.date, today);
    if (age >= 1 && age <= 7) later.push(row.weight);
    if (age >= 8 && age <= 14) earlier.push(row.weight);
  }
  return earlier.length >= 3 && later.length >= 3
    ? Number((StatsManager.median(earlier) - StatsManager.median(later)).toFixed(2)) : null;
}

export function estimateCalorieDeficit({ today, weight, goalWeight, goalDate, weights, files, manual, previous, maxDeficit }) {
  if (goalWeight >= weight - 0.3) return { deficit: 0, decision: 'maintenance' };
  const days = goalDate > today ? daysBetween(today, goalDate) : null;
  const rate = days ? Math.min(0.0075, (weight - goalWeight) * 7 / Math.max(7, days) / weight) : 0.003;
  const starting = rate < 0.002 ? 100 : rate < 0.004 ? 200 : rate < 0.006 ? 300 : 400;
  const { mealDays, recordedMedian } = recentFoodEvidence(files, manual, today);
  const weightLoss = recentWeightLoss(weights, today);
  const last = previous?.deficitMode === 'auto' && previous.goalWeight === goalWeight && previous.goalDate === goalDate
    ? previous : null;
  const reviewDue = !last || daysBetween(last.revisedAt, today) >= 7;
  let deficit = weightLoss === null || recordedMedian === null ? Math.min(250, starting) : starting;
  let decision = weightLoss === null || recordedMedian === null ? 'limited' : 'goal';
  if (last) {
    deficit = Math.min(starting, last.deficit);
    decision = 'steady';
    // 只在近期餐食记录与原计划相符、两段体重都有足够数据时逐步加大缺口。
    if (reviewDue && weightLoss !== null && weightLoss < rate * weight - 0.1 && recordedMedian !== null
        && Math.abs(recordedMedian - last.target) <= 150) {
      deficit = Math.min(starting, last.deficit + 50);
      if (deficit > last.deficit) decision = 'adjusted';
    }
  }
  if (reviewDue && weightLoss !== null && weightLoss >= Math.max(rate * weight + 0.25, weight * 0.008)) {
    deficit = Math.max(0, deficit - 100);
    decision = 'faster';
  }
  return { deficit: Math.min(deficit, maxDeficit), decision, mealDays, weightLoss, recordedMedian };
}
