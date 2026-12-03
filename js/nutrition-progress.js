// 饮食进度来源于本轮实际保存的记录，卡片随对话保存当时的数值。
import { StatsManager } from './stats-manager.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validCalories = (value) => Number.isFinite(value) && value >= 0;
const formatCalories = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });

export function readNutritionGoals(bodyMetrics) {
  const lines = (bodyMetrics || '').split(/\r?\n/);
  const start = lines.findIndex(line => /^#{2,3}\s+营养目标\s*$/.test(line));
  const goals = {};
  if (start < 0) return goals;
  for (const line of lines.slice(start + 1)) {
    if (/^#{1,3}\s+/.test(line)) break;
    const match = line.replace(/\*\*/g, '').match(
      /^\s*(?:[-*]\s+)?(?:每日|每天)?\s*(?:目标)?(热量|目标摄入|蛋白质|碳水(?:化合物)?|脂肪)(?:目标)?\s*[:：]\s*[~≈约]?\s*(\d+(?:\.\d+)?)\s*(?:[-~～–—至]\s*(\d+(?:\.\d+)?)\s*)?(kcal|千卡|大卡|g|克)?(?:\s*\/\s*天)?\s*$/i
    );
    if (!match) continue;
    const [, label, low, high = low, unit] = match;
    const key = { 蛋白质: 'protein', 碳水: 'carbs', 碳水化合物: 'carbs', 脂肪: 'fat' }[label] || 'total';
    if (unit && /^(?:g|克)$/i.test(unit) === (key === 'total')) continue;
    const min = Number(low), max = Number(high);
    if (Number.isFinite(min) && Number.isFinite(max) && min > 0 && max >= min) goals[key] = { min, max };
  }
  return goals;
}

export function readCalorieGoal(bodyMetrics) {
  const goal = readNutritionGoals(bodyMetrics).total;
  return goal && goal.min === goal.max ? goal.min : null;
}

export function renderCalorieRing(intake, goal) {
  const hasGoal = validCalories(goal) && goal > 0;
  const progress = hasGoal ? Math.min(100, intake / goal * 100) : 0;
  return `<div class="nutrition-progress-ring" aria-hidden="true">
    <svg viewBox="0 0 100 100" fill="none">
      <circle class="nutrition-progress-track" cx="50" cy="50" r="43"/>
      ${progress > 0 ? `<circle class="nutrition-progress-arc" cx="50" cy="50" r="43" pathLength="100"
        stroke-dasharray="${progress.toFixed(2)} 100" transform="rotate(-90 50 50)"/>` : ''}
    </svg>
    <span>${hasGoal ? `${Math.round(progress)}%` : '—'}</span>
  </div>`;
}

function findNutritionUpdates(toolCalls) {
  const updates = new Map();
  for (const { tool, args, result } of toolCalls || []) {
    if (tool === 'write_file' || tool === 'append_file') {
      const date = /^diet\/(\d{4}-\d{2}-\d{2})\.md$/.exec(args?.path)?.[1];
      if (date && /^Written \d+ chars to /.test(result) && result.endsWith(` to ${args.path}`)) {
        if (!updates.has(date)) updates.set(date, null);
      }
    } else if (tool === 'record_metrics' && Array.isArray(args?.meals) && args.meals.some(meal =>
      typeof meal?.name === 'string' && meal.name.trim() && Number.isFinite(Number(meal.kcal)) && Number(meal.kcal) > 0
    )) {
      try {
        const saved = JSON.parse(result);
        if (saved?.success === true && typeof saved.date === 'string' && DATE.test(saved.date) && validCalories(saved.total)) {
          updates.set(saved.date, saved.total);
        }
      } catch { /* 工具可能返回失败提示文本 */ }
    }
  }
  return updates;
}

export async function loadNutritionProgress(toolCalls, fm, exerciseManager) {
  const updates = findNutritionUpdates(toolCalls);
  if (!updates.size) return [];
  const stats = new StatsManager(fm);
  const goal = readCalorieGoal(await fm.readFile('BODY_METRICS.md').catch(() => null));
  const snapshots = await Promise.all([...updates].map(async ([date, recordedTotal]) => {
    const dayStats = await stats.getCaloriesDay(date).catch(() => null);
    const intake = dayStats?.total ?? recordedTotal;
    if (!validCalories(intake)) return null;
    const day = await exerciseManager.getDaySummary(date).catch(() => null);
    const exercise = day && (day.count === 0 || day.estimatedCount > 0) && validCalories(day.totalKcal)
      ? day.totalKcal
      : null;
    return { date, intake, goal, exercise };
  }));
  return snapshots.filter(Boolean);
}

export function renderNutritionProgress(snapshots) {
  if (!Array.isArray(snapshots)) return '';
  return snapshots.map(snapshot => {
    if (!snapshot || typeof snapshot.date !== 'string' || !DATE.test(snapshot.date) || !validCalories(snapshot.intake)) return '';
    const { date, intake, goal, exercise } = snapshot;
    const hasGoal = validCalories(goal) && goal > 0;
    const remaining = hasGoal ? goal - intake : null;
    const calories = value => `${formatCalories.format(value)} <span class="nutrition-progress-unit">千卡</span>`;
    return `<section class="nutrition-progress" aria-label="${date} 饮食进度">
      <div class="nutrition-progress-main">
        <div class="nutrition-progress-summary">
          <header class="nutrition-progress-header">
            <span>饮食进度</span>
            <time datetime="${date}">${date}</time>
          </header>
          <div class="nutrition-progress-intake-label">已记录摄入</div>
          <div class="nutrition-progress-intake">${calories(intake)}</div>
          <div class="nutrition-progress-goal">${hasGoal ? `目标 ${formatCalories.format(goal)} 千卡` : '未设热量目标'}</div>
        </div>
        ${renderCalorieRing(intake, goal)}
      </div>
      <dl class="nutrition-progress-stats">
        <div><dt>${remaining !== null && remaining < 0 ? '超出目标' : '剩余热量'}</dt>
          <dd>${remaining === null ? '—' : calories(Math.abs(remaining))}</dd></div>
        <div><dt>估算运动消耗</dt><dd>${validCalories(exercise) ? calories(exercise) : '暂无估算'}</dd></div>
      </dl>
    </section>`;
  }).join('');
}
