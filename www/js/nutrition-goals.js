export const NUTRITION_GOAL_HISTORY_PATH = '.meta/nutrition-goals.json';
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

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

function sameGoals(a, b) {
  return Object.keys(a).length === Object.keys(b).length
    && Object.keys(a).every(key => a[key].min === b[key]?.min && a[key].max === b[key]?.max);
}

export async function saveNutritionGoalSnapshot(fm, date) {
  await fm.updateFiles(['BODY_METRICS.md', NUTRITION_GOAL_HISTORY_PATH], files => {
    const goals = readNutritionGoals(files['BODY_METRICS.md']);
    const history = readNutritionGoalHistory(files[NUTRITION_GOAL_HISTORY_PATH]);
    const previous = history.findLast(entry => entry.date <= date);
    if (sameGoals(previous?.goals ?? {}, goals)) return {};
    const next = [...history.filter(entry => entry.date !== date), { date, goals }];
    return { [NUTRITION_GOAL_HISTORY_PATH]: JSON.stringify(next.sort((a, b) => a.date.localeCompare(b.date))) };
  });
}
