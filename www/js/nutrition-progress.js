// 饮食进度来源于本轮实际保存的记录，卡片随对话保存当时的数值。
import { StatsManager } from './stats-manager.js';
import { calorieBasisForDate, calorieBasisLines, goalsForDate, loadNutritionGoalState } from './nutrition-goals.js';
export { readNutritionGoals } from './nutrition-goals.js';

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const validAmount = value => Number.isFinite(value) && value >= 0;
const format = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 1 });
const macros = { carbs: '碳水', protein: '蛋白质', fat: '脂肪' };

export function renderCalorieRing(intake, goal) {
  if (!validAmount(goal) || goal === 0) return '';
  const progress = Math.min(100, intake / goal * 100);
  return `<div class="nutrition-progress-ring" aria-hidden="true">
    <svg viewBox="0 0 100 100" fill="none">
      <circle class="nutrition-progress-track" cx="50" cy="50" r="43"/>
      ${progress > 0 ? `<circle class="nutrition-progress-arc" cx="50" cy="50" r="43" pathLength="100"
        stroke-dasharray="${progress.toFixed(2)} 100" transform="rotate(-90 50 50)"/>` : ''}
    </svg>
    <span>${Math.round(progress)}%</span>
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
        if (saved?.success === true && typeof saved.date === 'string' && DATE.test(saved.date) && validAmount(saved.total)) {
          updates.set(saved.date, saved.total);
        }
      } catch { /* 工具可能返回失败提示文本 */ }
    }
  }
  return updates;
}

export async function loadNutritionProgress(toolCalls, fm, exerciseManager, today) {
  const updates = findNutritionUpdates(toolCalls);
  if (!updates.size) return [];
  const stats = new StatsManager(fm);
  const { goals, history } = await loadNutritionGoalState(fm, today);
  const snapshots = await Promise.all([...updates].map(async ([date, recordedTotal]) => {
    const [dayStats, day] = await Promise.all([
      stats.getCaloriesDay(date).catch(() => null),
      exerciseManager.getDaySummary(date).catch(() => null)
    ]);
    const intake = dayStats?.total ?? recordedTotal;
    if (!validAmount(intake)) return null;
    const target = goalsForDate(date, today, goals, history).total;
    const goal = target && target.min === target.max ? target.min : target ?? null;
    const basis = target && calorieBasisForDate(date, history);
    const exercise = day && (day.count === 0 || day.estimatedCount > 0) && validAmount(day.totalKcal)
      ? day.totalKcal
      : null;
    const nutrients = Object.fromEntries(Object.keys(macros).filter(key => validAmount(dayStats?.[key]))
      .map(key => [key, dayStats[key]]));
    return { date, intake, goal, exercise, ...(basis && { basis }), ...(Object.keys(nutrients).length && { nutrients }) };
  }));
  return snapshots.filter(Boolean);
}

function renderCalorieRange(intake, { min, max }) {
  const scale = Math.max(intake, max) * 1.08;
  const offset = min / scale * 100;
  const width = (max - min) / scale * 100;
  return `<div class="nutrition-progress-range" aria-hidden="true">
    <i style="width:${intake / scale * 100}%"></i>
    <b style="inset-inline-start:${offset}%;width:${width}%"></b>
  </div>`;
}

function renderNutrients(nutrients) {
  const rows = Object.entries(macros).filter(([key]) => validAmount(nutrients?.[key]));
  if (!rows.length) return '';
  const total = rows.reduce((sum, [key]) => sum + nutrients[key], 0);
  const composition = rows.length === Object.keys(macros).length && total > 0;
  return `<div class="nutrition-progress-nutrients">
    <div class="nutrition-progress-caption">${composition ? '营养构成 · 按克数' : '已记录营养'}</div>
    ${composition ? `<div class="nutrition-progress-composition" aria-hidden="true">${rows.map(([key]) =>
      `<i class="nutrition-progress-${key}" style="width:${nutrients[key] / total * 100}%"></i>`).join('')}</div>` : ''}
    <dl class="nutrition-progress-legend">${rows.map(([key, label]) => `<div class="nutrition-progress-${key}">
      <dt>${label}</dt><dd>${format.format(nutrients[key])} 克</dd></div>`).join('')}</dl>
  </div>`;
}

export function renderNutritionProgress(snapshots) {
  if (!Array.isArray(snapshots)) return '';
  return snapshots.map(snapshot => {
    if (!snapshot || typeof snapshot.date !== 'string' || !DATE.test(snapshot.date) || !validAmount(snapshot.intake)) return '';
    const { date, intake, goal, exercise, nutrients } = snapshot;
    const basis = calorieBasisLines(snapshot.basis);
    const fixed = validAmount(goal) && goal > 0;
    const range = validAmount(goal?.min) && goal.min > 0 && validAmount(goal.max) && goal.max > goal.min;
    const min = fixed ? goal : range ? goal.min : null;
    const max = fixed ? goal : range ? goal.max : null;
    const targetText = fixed ? format.format(goal) : range ? `${format.format(min)}–${format.format(max)}` : '';
    const calories = value => `${format.format(value)} <span class="nutrition-progress-unit">千卡</span>`;
    const difference = min === null ? '' : intake < min
      ? `<div><dt>${fixed ? '剩余热量' : '距目标下限'}</dt><dd>${calories(min - intake)}</dd></div>`
      : intake > max
        ? `<div><dt>${fixed ? '超出目标' : '超出目标上限'}</dt><dd>${calories(intake - max)}</dd></div>`
        : `<div><dt>热量进度</dt><dd>${fixed ? '已达目标' : '在目标范围内'}</dd></div>`;
    const exerciseStat = exercise === 0 ? '' : `<div><dt>估算运动消耗</dt><dd>${validAmount(exercise) ? calories(exercise) : '暂无估算'}</dd></div>`;
    return `<section class="nutrition-progress" aria-label="${date} 饮食进度">
      <header class="nutrition-progress-header">
        <span>饮食进度</span><time datetime="${date}">${date}</time>
      </header>
      <div class="nutrition-progress-main${fixed ? ' nutrition-progress-main-ring' : ''}">
        <div class="nutrition-progress-summary">
          <div class="nutrition-progress-intake-label">已记录摄入</div>
          <div class="nutrition-progress-intake">${calories(intake)}</div>
          <div class="nutrition-progress-goal">${targetText ? `${basis.length ? '估算目标' : '目标'} <span class="nutrition-progress-target-value">${targetText} 千卡</span>` : '未设热量目标 · <button type="button" class="calorie-plan-link" data-open-calorie-plan>设置</button>'}</div>
        </div>
        ${fixed ? renderCalorieRing(intake, goal) : ''}
      </div>
      ${range ? renderCalorieRange(intake, goal) : ''}
      ${renderNutrients(nutrients)}
      ${difference || exerciseStat ? `<dl class="nutrition-progress-stats">${difference}${exerciseStat}</dl>` : ''}
      ${basis.length ? `<details class="nutrition-progress-basis"><summary>查看热量目标依据</summary><ul>${basis.map(line => `<li>${line}</li>`).join('')}</ul></details>` : ''}
    </section>`;
  }).join('');
}
