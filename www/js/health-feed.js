import { StatsManager } from './stats-manager.js';
import { ExerciseManager } from './exercise-manager.js';
import { readNutritionGoals } from './nutrition-progress.js';

export const HEALTH_METRICS = {
  total: { label: '热量', unit: '千卡' },
  protein: { label: '蛋白质', unit: '克' },
  carbs: { label: '碳水', unit: '克' },
  fat: { label: '脂肪', unit: '克' }
};

export const HEALTH_CATEGORIES = { weight: '体重', diet: '饮食', training: '训练' };
const within = (date, start, end) => typeof date === 'string' && datePattern.test(date) && date >= start && date <= end;
const measured = value => Number.isFinite(value) && value >= 0;
const shift = StatsManager._shiftDate;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const formatNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const healthNumber = value => formatNumber.format(value);

function monday(date) {
  const weekday = new Date(date + 'T00:00:00').getDay();
  return shift(date, -((weekday + 6) % 7));
}

function datedCard(kind, category, date, info) {
  return { id: kind + ':' + date, kind, category, date, ...info };
}

function weightCard(date, weights) {
  const points = weights.filter(row => within(row.date, shift(date, -29), date) && measured(row.weight) && row.weight > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = points.at(-1);
  if (last?.date !== date) return null;
  const samples = points.filter(row => within(row.date, shift(date, -28), shift(date, -1)))
    .map(row => row.weight).sort((a, b) => a - b);
  const middle = Math.floor(samples.length / 2);
  const baseline = samples.length < 7 ? null : (samples[middle] + samples[Math.ceil(samples.length / 2) - 1]) / 2;
  const delta = baseline === null ? null : Math.round((last.weight - baseline) * 10) / 10;
  const title = delta === null ? `最近一次称重 ${healthNumber(last.weight)} 公斤` : Math.abs(delta) < 0.5
    ? '这次体重接近近期水平'
    : `比近期水平${delta > 0 ? '高' : '低'} ${healthNumber(Math.abs(delta))} 公斤`;
  return datedCard('weight', 'weight', date, {
    title,
    description: baseline === null ? `近 30 天有 ${points.length} 天称重` : `前 28 天有 ${samples.length} 天称重 · 中位数 ${healthNumber(baseline)} 公斤`,
    question: `帮我解读 ${date} 的体重和近期走势。`,
    chart: { type: points.length === 1 ? 'value' : points.length === 2 ? 'points' : 'line', points, baseline },
    evidence: points.map(row => `${row.date} · ${healthNumber(row.weight)} 公斤`),
    facts: {
      date, weightKg: last.weight, baselineKg: baseline, baselineDays: samples.length,
      baselineRange: [shift(date, -28), shift(date, -1)], measuredDays: points.length,
      recentWeights: points.slice(-5).map(({ date, weight }) => ({ date, weight }))
    },
    paths: [...new Set(points.map(row => row.source ?? 'BODY_METRICS.md'))]
  });
}

function dietCard(date, day, today, goals) {
  const activeGoals = date === today ? goals : {};
  const metrics = Object.entries(HEALTH_METRICS).map(([key, { label, unit }]) => ({
    key, label, unit, value: measured(day?.[key]) ? day[key] : null, goal: activeGoals[key]
  }));
  if (metrics.every(row => row.value === null)) return null;
  const [kcal, ...macros] = metrics;
  const targets = metrics.some(({ key, goal, value }) => value !== null && goal && (key !== 'total' || goal.min !== goal.max));
  const compose = macros.every(row => row.value !== null) && macros.some(row => row.value > 0);
  const type = targets ? 'goals' : kcal.value !== null && kcal.goal ? 'ring' : compose ? 'composition' : 'nutritionValues';
  const meals = Array.isArray(day.meals) ? day.meals.filter(meal => typeof meal === 'string') : [];
  return datedCard('diet', 'diet', date, {
    title: kcal.value === null ? '已记录营养摄入' : `已记录摄入约 ${healthNumber(kcal.value)} 千卡`,
    description: [date === today && '截至目前', meals.length && `已记录 ${meals.length} 餐`, '饮食数据为估算值'].filter(Boolean).join(' · '),
    question: `帮我解读 ${date} 的饮食记录，看看最值得留意的一点。`,
    chart: { type, metrics },
    evidence: [
      ...meals,
      ...metrics.map(({ label, unit, value }) => `${label} · ${value === null ? '未记录' : '约 ' + healthNumber(value) + ' ' + unit}`)
    ],
    facts: { date, mealCount: meals.length, meals: meals.slice(0, 6).map(meal => meal.slice(0, 40)),
      estimatedIntake: Object.fromEntries(metrics.map(row => [row.key, row.value])), goals: activeGoals },
    paths: [...(day.sources ?? [`diet/${date}.md`]), ...(Object.keys(activeGoals).length ? ['BODY_METRICS.md'] : [])]
  });
}

function strengthActions(record) {
  return (Array.isArray(record.exercises) ? record.exercises : []).filter(action => typeof action?.name === 'string' && Array.isArray(action.sets));
}

function comparableSets(action) {
  const loadToReps = new Map();
  for (const set of action.sets) {
    if (!measured(set?.loadKg) || !Number.isSafeInteger(set.reps) || set.reps <= 0) continue;
    loadToReps.set(set.loadKg, Math.max(loadToReps.get(set.loadKg) ?? 0, set.reps));
  }
  return loadToReps;
}

function compareSets(action, prior) {
  const before = comparableSets(prior);
  const after = comparableSets(action);
  const common = [...after.keys()].filter(load => before.has(load));
  if (!common.length) return null;
  const loadKg = Math.max(...common);
  return { loadKg, beforeReps: before.get(loadKg), afterReps: after.get(loadKg) };
}

function strengthCard(record, action, prior, comparison) {
  const date = record.date;
  const { beforeReps, afterReps, loadKg } = comparison;
  const delta = afterReps - beforeReps;
  const load = loadKg === 0 ? '自重' : healthNumber(loadKg) + ' 公斤';
  const actionKey = ExerciseManager.exerciseKey(action);
  const sameDay = record.date === prior.date;
  const beforeLabel = [prior.date, sameDay && prior.time].filter(Boolean).join(' ');
  const afterLabel = [date, sameDay && record.time].filter(Boolean).join(' ');
  return datedCard('strength', 'training', date, {
    title: delta > 0 ? `${action.name}同负重多做了 ${delta} 次` : `${action.name}的两次训练对比`,
    description: `${load} · ${beforeReps} 次 → ${afterReps} 次`,
    question: `帮我对比 ${beforeLabel} 和 ${afterLabel} 的${action.name}训练，看看这次的变化。`,
    chart: { type: 'comparison', load, pairs: [
      { label: '上次', date: beforeLabel, value: beforeReps },
      { label: '本次', date: afterLabel, value: afterReps }
    ] },
    evidence: [`${beforeLabel} · ${load} × ${beforeReps} 次`, `${afterLabel} · ${load} × ${afterReps} 次`],
    reference: { recordId: record.id, priorId: prior.id, actionKey },
    facts: {
      action: action.name.slice(0, 100), loadKg, before: { date: prior.date, time: prior.time, reps: beforeReps },
      after: { date, time: record.time, reps: afterReps }, changeReps: delta
    },
    paths: [...new Set([`exercise/${prior.date}.md`, `exercise/${date}.md`])]
  });
}

function activityCard(date, exercises) {
  const start = shift(date, -6);
  const days = Array.from({ length: 7 }, (_, index) => {
    const day = shift(start, index);
    const entries = exercises.filter(record => record.date === day);
    const timed = entries.filter(record => Number.isFinite(record.durationMin) && record.durationMin > 0);
    return { date: day, count: entries.length, timed: timed.length, min: timed.reduce((sum, record) => sum + record.durationMin, 0) };
  });
  const count = days.reduce((sum, day) => sum + day.count, 0);
  if (!count) return null;
  const activeDays = days.filter(day => day.count > 0).length;
  const timedDays = days.filter(day => day.timed > 0).length;
  const minutes = days.reduce((sum, day) => sum + day.min, 0);
  return datedCard('activity', 'training', date, {
    title: `近 7 天记录了 ${count} 次运动`,
    description: `${activeDays} 天有运动记录 · ${timedDays ? '已记录 ' + healthNumber(minutes) + ' 分钟' : '时长未记录'}`,
    question: `帮我回顾 ${start} 到 ${date} 的运动记录。`,
    chart: { type: 'bars', days, metric: timedDays ? 'min' : 'count' },
    evidence: days.map(row => `${row.date} · ${row.count} 次${row.count ? row.timed
      ? ' · 已记录 ' + healthNumber(row.min) + ' 分钟' : ' · 时长未记录' : ''}`),
    facts: { start, end: date, activeDays, count, minutes: timedDays ? minutes : null, days },
    paths: days.filter(day => day.count).map(day => `exercise/${day.date}.md`)
  });
}

export function buildHealthFeed({ today, weights = [], calories = [], goals = {}, exercises = [] }) {
  const start = shift(today, -29);
  const weeks = new Map();
  for (const row of weights) {
    if (!within(row.date, start, today) || !measured(row.weight) || row.weight <= 0) continue;
    const week = monday(row.date);
    if (!weeks.has(week) || weeks.get(week) < row.date) weeks.set(week, row.date);
  }
  const weight = [...weeks.values()].map(date => weightCard(date, weights)).filter(Boolean);
  const diet = calories.filter(row => within(row.date, start, today))
    .map(row => dietCard(row.date, row, today, goals)).filter(Boolean);

  const strength = new Map();
  const sessions = exercises.filter(record => within(record.date, shift(start, -30), today)).sort(ExerciseManager.compareRecords);
  const priorByAction = new Map();
  for (const record of [...sessions].reverse()) {
    for (const action of strengthActions(record)) {
      const key = ExerciseManager.exerciseKey(action);
      const priors = priorByAction.get(key) ?? [];
      if (record.date >= start) {
        for (const item of priors) {
          if (item.record.date < shift(record.date, -30)) break;
          if (item.record.id === record.id) continue;
          const comparison = compareSets(action, item.action);
          if (!comparison) continue;
          const delta = comparison.afterReps - comparison.beforeReps;
          const winner = strength.get(record.date);
          if (delta > 0 && (!winner || delta > winner.facts.changeReps || (delta === winner.facts.changeReps && winner.facts.after.time <= record.time))) {
            strength.set(record.date, strengthCard(record, action, item.record, comparison));
          }
          break;
        }
      }
      priorByAction.set(key, [{ record, action }, ...priors]);
    }
  }
  const workout = [...strength.values()];
  if (!workout.some(card => card.date >= shift(today, -6))) {
    const recap = activityCard(today, exercises);
    if (recap) workout.push(recap);
  }
  return [...weight, ...diet, ...workout].sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind));
}

export async function loadHealthData(stats, exercise, fm, today) {
  const [daily, workout, metrics] = await Promise.allSettled([
    stats.getDailyStats(false, { partial: true }),
    exercise.getRecentRecords(60, today),
    fm.readFile('BODY_METRICS.md')
  ]);
  const errors = { ...daily.value?.errors };
  if (daily.status === 'rejected') errors.weight = errors.diet = daily.reason;
  if (workout.status === 'rejected') errors.training = workout.reason;
  return {
    today, weights: daily.value?.weights ?? [], calories: daily.value?.calories ?? [],
    goals: readNutritionGoals(metrics.value), exercises: workout.value ?? [], errors
  };
}

export function healthReference(card) {
  return { kind: card.kind, date: card.date, ...card.reference };
}

export async function resolveHealthReference(ref, { stats, exercise, fm, today }) {
  if (!datePattern.test(ref.date)) return null;
  if (ref.kind === 'weight') {
    const { weights } = await stats.getDailyStats(false, { partial: true });
    return weightCard(ref.date, weights);
  }
  if (ref.kind === 'diet') {
    const [day, metrics] = await Promise.all([
      stats.getCaloriesDay(ref.date, { includeSources: true }), fm.readFile('BODY_METRICS.md').catch(() => null)
    ]);
    return dietCard(ref.date, day, today, readNutritionGoals(metrics));
  }
  if (ref.kind === 'activity') return activityCard(ref.date, await exercise.getRecentRecords(7, ref.date));
  if (ref.kind !== 'strength') return null;
  const sessions = await exercise.getRecentRecords(31, ref.date);
  const record = sessions.find(row => row.id === ref.recordId);
  const prior = sessions.find(row => row.id === ref.priorId);
  if (!record || !prior || record.date !== ref.date || ExerciseManager.compareRecords(record, prior) >= 0) return null;
  const action = strengthActions(record).find(row => ExerciseManager.exerciseKey(row) === ref.actionKey);
  const previous = strengthActions(prior).find(row => ExerciseManager.exerciseKey(row) === ref.actionKey);
  const comparison = action && previous ? compareSets(action, previous) : null;
  return comparison ? strengthCard(record, action, prior, comparison) : null;
}
