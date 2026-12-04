import { StatsManager } from './stats-manager.js';
import { ExerciseManager } from './exercise-manager.js';
import { calorieBasisForDate, calorieBasisLines, goalsForDate, loadNutritionGoalState, NUTRITION_GOAL_HISTORY_PATH } from './nutrition-goals.js';
import { loadDietInsight, loadWeeklyDietInsights, weekStart } from './diet-insights.js';
import { BODY_HISTORY_KEY, BODY_METRICS_KEY, bodyMetricSourceLabel, bodyReadingLines, hasComposition, readBodyMeasurements, summarizeBodyMeasurement } from './body-measurements.js';
import { BODY_METRICS, bodyMetricText } from './body-metrics-schema.js';

export const HEALTH_METRICS = {
  total: { label: '热量', unit: '千卡' },
  protein: { label: '蛋白质', unit: '克' },
  carbs: { label: '碳水', unit: '克' },
  fat: { label: '脂肪', unit: '克' },
  fiber: { label: '膳食纤维', unit: '克' }
};

export const HEALTH_CATEGORIES = { weight: '体重', diet: '饮食', training: '训练' };
const within = (date, start, end) => typeof date === 'string' && datePattern.test(date) && date >= start && date <= end;
const measured = value => Number.isFinite(value) && value >= 0;
const shift = StatsManager._shiftDate;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const formatNumber = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
export const healthNumber = value => formatNumber.format(value);

function datedCard(kind, category, date, info) {
  return { id: kind + ':' + date, kind, category, date, ...info };
}

function weightCard(date, weights) {
  const points = weights.filter(row => within(row.date, shift(date, -29), date) && measured(row.weight) && row.weight > 0)
    .sort((a, b) => a.date.localeCompare(b.date));
  const last = points.at(-1);
  if (last?.date !== date) return null;
  const samples = points.filter(row => within(row.date, shift(date, -28), shift(date, -1))).map(row => row.weight);
  const baseline = samples.length < 7 ? null : StatsManager.median(samples);
  const delta = baseline === null ? null : Math.round((last.weight - baseline) * 10) / 10;
  const midpoint = shift(date, -14);
  const earlier = points.filter(row => row.date < midpoint).map(row => row.weight);
  const later = points.filter(row => row.date >= midpoint).map(row => row.weight);
  const earlierMedian = earlier.length >= 3 ? StatsManager.median(earlier) : null;
  const laterMedian = later.length >= 3 ? StatsManager.median(later) : null;
  const trend = earlierMedian !== null && laterMedian !== null ? laterMedian - earlierMedian : null;
  const preceding = points.at(-2);
  const recent = preceding && preceding.date >= shift(date, -3) ? last.weight - preceding.weight : null;
  const hasTrend = trend !== null && Math.abs(trend) >= 0.5 - 1e-8;
  const hasRecent = recent !== null && Math.abs(recent) >= 0.3 - 1e-8;
  const recentTitle = hasRecent ? `最近一笔${recent > 0 ? '上升' : '回落'}了 ${healthNumber(Math.abs(recent))} 公斤` : '';
  const fallback = delta === null ? `最近一次称重 ${last.weight} 公斤` : Math.abs(delta) < 0.5
    ? '这次体重接近近期水平'
    : `比近期水平${delta > 0 ? '高' : '低'} ${healthNumber(Math.abs(delta))} 公斤`;
  const title = hasTrend ? `近 30 天后半段体重较${trend > 0 ? '高' : '低'}${recentTitle ? '，' + recentTitle : ''}` : recentTitle || fallback;
  const details = [`近 30 天有 ${points.length} 天称重。`];
  if (hasTrend) details.push(`前半段中位数 ${healthNumber(earlierMedian)} 公斤，后半段 ${healthNumber(laterMedian)} 公斤。`);
  if (hasRecent) details.push(`${preceding.date.slice(5)}称重 ${preceding.weight} 公斤，最近一笔为 ${last.weight} 公斤。`);
  else if (baseline !== null) details.push(`此前 28 天的个人中位数为 ${healthNumber(baseline)} 公斤。`);
  return datedCard('weight', 'weight', date, {
    title,
    description: details.join(''),
    question: `帮我解读 ${date} 的体重和近期走势。`,
    chart: { type: points.length === 1 ? 'value' : points.length === 2 ? 'points' : 'line', points, baseline },
    evidence: points.map(row => `${row.date} · ${row.weight} 公斤`),
    facts: {
      date, weightKg: last.weight, baselineKg: baseline, baselineDays: samples.length,
      baselineRange: [shift(date, -28), shift(date, -1)], measuredDays: points.length,
      halfMedians: hasTrend ? [earlierMedian, laterMedian] : null,
      previousMeasurement: hasRecent ? { date: preceding.date, weight: preceding.weight } : null,
      recentWeights: points.slice(-5).map(({ date, weight }) => ({ date, weight }))
    },
    paths: [...new Set(points.map(row => row.source ?? 'BODY_METRICS.md'))]
  });
}

const fiberSources = { label: '用户/标签', tfda: '食藥署数据库换算', usda: 'USDA 数据库换算', ai: 'AI 粗估' };
const amountRange = ({ min, max }) => min === max ? healthNumber(min) : `${healthNumber(min)}–${healthNumber(max)}`;

function dietCard(date, day, today, goals, goalHistory = []) {
  const activeGoals = goalsForDate(date, today, goals, goalHistory);
  const calorieBasis = activeGoals.total ? calorieBasisForDate(date, goalHistory) : null;
  const fiber = day?.fiber;
  const metrics = Object.entries(HEALTH_METRICS).map(([key, { label, unit }]) => ({
    key, label, unit, value: measured(day?.[key]) ? day[key] : null, goal: activeGoals[key]
  }));
  if (fiber) {
    const row = metrics.at(-1);
    row.range = fiber;
    if (fiber.complete && !fiber.rough && fiber.min === fiber.max) row.value = fiber.min;
  }
  if (!fiber && metrics.every(row => row.value === null)) return null;
  const kcal = metrics[0];
  const macros = metrics.slice(1, 4);
  const targets = metrics.some(({ key, goal, value, range }) => (value !== null || range) && goal && (key !== 'total' || goal.min !== goal.max));
  const compose = macros.every(row => row.value !== null) && macros.some(row => row.value > 0);
  const type = targets ? 'goals' : kcal.value !== null && kcal.goal ? 'ring' : compose ? 'composition' : 'nutritionValues';
  const meals = Array.isArray(day.meals) ? day.meals.filter(meal => typeof meal === 'string') : [];
  const fullDay = date < today && ['早餐|早饭', '午餐|午饭', '晚餐|晚饭'].every(pattern => new RegExp(pattern).test(meals.join('、')));
  const deviations = metrics.flatMap(({ label, unit, value, goal }) => {
    if (value === null || !goal) return [];
    if (value > goal.max) return [{ label, text: `高于目标上限 ${healthNumber(value - goal.max)} ${unit}`, score: (value - goal.max) / goal.max }];
    if (fullDay && value < goal.min) return [{ label, text: `低于目标下限 ${healthNumber(goal.min - value)} ${unit}`, score: (goal.min - value) / goal.min }];
    return [];
  }).sort((a, b) => b.score - a.score);
  const [primary, secondary] = deviations;
  const defaultTitle = kcal.value === null ? '已记录营养摄入' : `已记录摄入约 ${healthNumber(kcal.value)} 千卡`;
  const coverage = meals.length ? `有 ${meals.length} 餐营养记录。` : '显示已记录的营养数据。';
  const fiberDetail = fiber ? `膳食纤维${fiber.rough ? '含 AI 粗估' : '记录值'}约 ${amountRange(fiber)} 克${fiber.complete ? '。' : '，部分餐食缺项。'}` : '';
  return datedCard('diet', 'diet', date, {
    title: primary ? `已记录的${primary.label}${primary.text}` : defaultTitle,
    description: [date === today && '截至目前，', coverage, secondary && `已记录的${secondary.label}${secondary.text}。`, fiberDetail].filter(Boolean).join(''),
    question: `帮我解读 ${date} 的饮食记录${primary ? '，结合记录说说' + primary.label + '的变化' : '，看看最值得留意的一点'}。`,
    chart: { type, metrics },
    evidence: [
      ...meals,
      ...calorieBasisLines(calorieBasis),
      ...metrics.map(({ label, unit, value, range }) => `${label} · ${range ? '约 ' + amountRange(range) + ' ' + unit : value === null ? '未记录' : '约 ' + healthNumber(value) + ' ' + unit}`),
      ...(fiber?.meals ?? []).flatMap(meal => meal.items.map(item =>
        `${meal.heading} · ${item.name} · ${amountRange(item)} 克 · ${fiberSources[item.source] ?? item.source}${item.sample ? '（' + item.sample + '，' + item.version + '，每100克 ' + item.per100 + '克，记录分量 ' + item.grams + '克）' : item.basis ? '（' + item.basis + '）' : ''}`))
    ],
    facts: { date, mealCount: meals.length, meals: meals.slice(0, 6).map(meal => meal.slice(0, 40)),
      estimatedIntake: Object.fromEntries(metrics.map(row => [row.key, row.value])), goals: activeGoals,
      ...(calorieBasis && { calorieGoalBasis: calorieBasis }),
      fiber: fiber ? { min: fiber.min, max: fiber.max, complete: fiber.complete, rough: Boolean(fiber.rough),
        totalMeals: fiber.totalMeals, coveredMeals: fiber.meals.filter(meal => meal.complete).length } : null },
    paths: [...(day.sources ?? [`diet/${date}.md`]), ...(Object.keys(activeGoals).length
      ? [date === today && !calorieBasis ? BODY_METRICS_KEY : NUTRITION_GOAL_HISTORY_PATH] : [])]
  });
}

function bodyCard(rows, current) {
  const summary = summarizeBodyMeasurement(rows, current);
  if (!summary) return null;
  const { metric, value, source, previous, baseline, baselineDays, otherReadings } = summary;
  const { label, unit } = BODY_METRICS[metric];
  const delta = previous ? value - previous.value : null;
  const render = reading => bodyMetricText(metric, healthNumber(reading));
  const change = unit === '%' ? `${healthNumber(Math.abs(delta))} 个百分点` : render(Math.abs(delta));
  const title = Math.abs(delta) >= 0.1 - 1e-8 ? `同秤${label}${delta > 0 ? '上升' : '下降'} ${change}`
    : `${label}记录 ${render(value)}`;
  return datedCard('body', 'weight', current.date, {
    title,
    description: [previous ? `本次 ${render(value)}，同秤上次 ${render(previous.value)}。` : `记录日期为 ${current.date}。`,
      baseline !== null && `前 28 天有 ${baselineDays} 天可比记录，中位数 ${render(baseline)}。`].filter(Boolean).join(''),
    chart: { type: 'bodyTrack', label, unit, value, previous: previous?.value, baseline },
    evidence: [`${current.date} · 本次 ${render(value)} · ${bodyMetricSourceLabel(current, metric, source)}`,
      ...(previous ? [`${previous.date} · 同秤上次 ${render(previous.value)}`] : []),
      ...(baseline !== null ? [`同秤个人基线 ${render(baseline)} · ${baselineDays} 天`] : []),
      ...otherReadings.map(item => `${item.date} · ${render(item.value)} · 设备或算法口径不同或未记录`),
      ...bodyReadingLines(current)],
    question: `帮我解读 ${current.date} 的${label}，先核对哪些读数能比较。`,
    reference: { measurementId: current.id },
    facts: { date: current.date, metric, unit, value, previous, baseline, baselineDays, recordedReadings: bodyReadingLines(current) },
    paths: [current.source === 'legacy' ? BODY_METRICS_KEY : BODY_HISTORY_KEY]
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

export function buildHealthFeed({ today, weights = [], calories = [], goals = {}, goalHistory = [], exercises = [],
  bodyMeasurements = [], dietInsight = null, weeklyDietInsights = [] }) {
  const start = shift(today, -29);
  const weeks = new Map();
  for (const row of weights) {
    if (!within(row.date, start, today) || !measured(row.weight) || row.weight <= 0) continue;
    const week = weekStart(row.date);
    if (!weeks.has(week) || weeks.get(week) < row.date) weeks.set(week, row.date);
  }
  const weight = [...weeks.values()].map(date => weightCard(date, weights)).filter(Boolean);
  const diet = calories.filter(row => within(row.date, start, today))
    .map(row => dietCard(row.date, row, today, goals, goalHistory)).filter(Boolean);
  if (dietInsight) diet.push(datedCard('diet-variety', 'diet', today, dietInsight));
  for (const insight of weeklyDietInsights) diet.push(datedCard('diet-variety', 'diet', insight.facts.end, insight));
  const body = new Map();
  const observed = bodyMeasurements.filter(row => within(row.date, start, today) && hasComposition(row))
    .sort((a, b) => (b.measuredAt || b.date).localeCompare(a.measuredAt || a.date));
  for (const row of observed) {
    const week = weekStart(row.date);
    if (body.has(week)) continue;
    const card = bodyCard(bodyMeasurements, row);
    if (!card.facts.previous || card.facts.previous.value !== card.facts.value) body.set(week, card);
  }
  if (!body.size && observed.length) body.set(weekStart(observed[0].date), bodyCard(bodyMeasurements, observed[0]));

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
  return [...weight, ...body.values(), ...diet, ...workout].sort((a, b) => b.date.localeCompare(a.date) || a.kind.localeCompare(b.kind));
}

export async function loadHealthData(stats, exercise, fm, today, { includeDietInsight = true } = {}) {
  const [daily, workout, metrics, insights, goalState, bodyFile] = await Promise.allSettled([
    stats.getDailyStats(false, { partial: true }),
    exercise.getRecentRecords(60, today),
    fm.readFile(BODY_METRICS_KEY),
    includeDietInsight ? loadWeeklyDietInsights(fm, today) : null,
    loadNutritionGoalState(fm, today),
    fm.readFile(BODY_HISTORY_KEY)
  ]);
  const errors = { ...daily.value?.errors };
  if (daily.status === 'rejected') errors.weight = errors.diet = daily.reason;
  if (workout.status === 'rejected') errors.training = workout.reason;
  let bodyMeasurements = [];
  try { bodyMeasurements = readBodyMeasurements(bodyFile.value, metrics.value); }
  catch (error) { console.warn('[健康] 体成分记录读取失败', error); }
  return {
    today, weights: daily.value?.weights ?? [], calories: daily.value?.calories ?? [],
    goals: goalState.value?.goals ?? {}, goalHistory: goalState.value?.history ?? [], caloriePlan: goalState.value?.plan ?? {}, exercises: workout.value ?? [],
    weeklyDietInsights: insights.value ?? [], bodyMeasurements, errors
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
    const [day, state] = await Promise.all([
      stats.getCaloriesDay(ref.date, { includeSources: true }), loadNutritionGoalState(fm, today)
    ]);
    return dietCard(ref.date, day, today, state.goals, state.history);
  }
  if (ref.kind === 'diet-variety') {
    if (ref.weekStart) {
      if (!datePattern.test(ref.weekStart) || !datePattern.test(today)) return null;
      const [insight] = await loadWeeklyDietInsights(fm, today, ref.weekStart);
      return insight ? datedCard(ref.kind, 'diet', insight.facts.end, insight) : null;
    }
    const insight = await loadDietInsight(fm, ref.date);
    return insight ? datedCard(ref.kind, 'diet', ref.date, insight) : null;
  }
  if (ref.kind === 'body') {
    const [raw, legacy] = await Promise.all([fm.readFile(BODY_HISTORY_KEY), fm.readFile(BODY_METRICS_KEY)]);
    const rows = readBodyMeasurements(raw, legacy);
    return bodyCard(rows, rows.find(row => row.id === ref.measurementId));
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
