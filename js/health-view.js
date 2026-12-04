import { StatsManager } from './stats-manager.js';
import { HEALTH_CATEGORIES, healthNumber } from './health-feed.js';
import { renderCalorieRing } from './nutrition-progress.js';
import { escapeHtml } from './md-render.js';

const icons = { weight: 'scale', diet: 'bowl', training: 'runner' };
const initials = { weight: '称体重', diet: '记饮食', training: '记运动' };
const numberUnit = (value, unit) => `${healthNumber(value)} ${unit}`;
const readout = text => `<output class="health-chart-reading" aria-live="polite">${escapeHtml(text)}</output>`;

export function chartWithReadout(html, reading) {
  if (!html.includes('data-chart-reading=')) return html;
  return `<div data-health-plot>${html}${readout(reading)}</div>`;
}

function renderNutritionRows(metrics, showGoals = false) {
  return `<dl class="health-nutrition-rows">${metrics.map(({ key, label, unit, value, goal, range }) => {
    let guide = '';
    if (showGoals && goal && (value !== null || range)) {
      const max = 1.1 * Math.max(value ?? 0, range?.max ?? 0, goal.max);
      const from = goal.min / max * 100;
      const to = goal.max / max * 100;
      const goalText = from === to ? healthNumber(goal.min) : `${healthNumber(goal.min)}–${healthNumber(goal.max)}`;
      const measuredWidth = range && range.min !== range.max
        ? `<i class="health-estimated-range" style="margin-inline-start:${range.min / max * 100}%;width:${(range.max - range.min) / max * 100}%"></i>`
        : `<i style="width:${(value ?? range?.min) / max * 100}%"></i>`;
      guide = `<div class="health-meter" aria-hidden="true">
        ${measuredWidth}
        <b class="${from === to ? 'health-meter-mark' : 'health-meter-range'}"
          style="inset-inline-start:${from}%;width:${to - from}%"></b>
        </div><span class="health-metric-goal">目标 ${goalText} ${unit}</span>`;
    }
    const displayed = range ? `${range.min === range.max ? healthNumber(range.min) : healthNumber(range.min) + '–' + healthNumber(range.max)} ${unit}`
      : value === null ? '未记录' : numberUnit(value, unit);
    return `<div class="health-nutrition-row health-metric-${key}"><dt>${label}</dt>
      <dd>${displayed}${range?.rough ? ' · AI 粗估' : ''}</dd>${guide}</div>`;
  }).join('')}</dl>`;
}

function nutritionChart({ type, metrics }) {
  const kcal = metrics[0];
  const macros = metrics.slice(1, 4);
  if (type === 'goals') return renderNutritionRows(metrics, true);
  if (type === 'ring') {
    const goal = kcal.goal.min;
    const difference = Math.round((goal - kcal.value) * 10) / 10;
    return `<div class="health-ring-chart">
      <div><span>记录日目标</span><strong>${numberUnit(goal, '千卡')}</strong>
      <span>${difference < 0 ? '超出目标' : '剩余热量'} ${numberUnit(Math.abs(difference), '千卡')}</span></div>
      ${renderCalorieRing(kcal.value, goal)}</div>${renderNutritionRows(metrics.slice(1))}`;
  }
  if (type === 'composition') {
    const sum = macros.reduce((total, row) => total + row.value, 0);
    return `<div class="health-composition">
      <span>三大营养素构成（按克数）</span>
      <div class="health-stack" aria-hidden="true">${macros.map(row =>
        `<b class="health-metric-${row.key}" style="flex-grow:${row.value / sum}"></b>`).join('')}</div>
      ${renderNutritionRows(metrics.slice(1))}</div>`;
  }
  return renderNutritionRows(metrics);
}

function activityChart({ days, metric }) {
  const unit = metric === 'min' ? '分钟' : '次';
  const max = Math.max(1, ...days.map(row => row[metric]));
  const reading = row => `${row.date} · ${!row.count ? '无运动记录' : metric === 'min' && !row.timed
    ? '时长未记录' : '已记录 ' + numberUnit(row[metric], unit)}${metric === 'min' && row.timed && row.timed < row.count ? '（部分训练缺时长）' : ''}`;
  return chartWithReadout(`<div class="health-bar-heading">${metric === 'min' ? '每日已记录时长' : '每日运动次数'}</div>
    <div class="health-day-bars" role="group" aria-label="近 7 天运动">
      ${days.map((row, index) => `<button type="button" class="health-bar-day" ${StatsManager.chartReadingAttributes(reading(row), index === days.length - 1)}>
        <span class="health-bar-space"><i class="${metric === 'min' && row.count && !row.timed ? 'health-bar-unknown' : ''}"
         style="height:${row[metric] / max * 100}%"></i></span><small>${row.date.slice(5)}</small></button>`).join('')}
    </div>`, reading(days.at(-1)));
}

function foodVarietyChart({ total, groups, foods, repeated }) {
  if (groups.every(group => group.label === '未分类')) {
    return `<dl class="health-nutrition-rows">${foods.map(([name, days]) =>
      `<div class="health-nutrition-row"><dt>${escapeHtml(name)}</dt><dd>${days} 天有记录</dd></div>`).join('')}</dl>`;
  }
  return `<dl class="health-nutrition-rows">${groups.map(({ label, count }) =>
    `<div class="health-nutrition-row"><dt>${escapeHtml(label)}</dt><dd>${count} 种</dd>
      <div class="health-meter" aria-hidden="true"><i style="width:${count / total * 100}%"></i></div></div>`).join('')}</dl>
    ${repeated ? `<p class="health-food-frequency">${escapeHtml(repeated.name)} · ${repeated.days} 天有记录</p>` : ''}`;
}

function foodCoverageChart({ days, groups }) {
  const current = days.findLastIndex(day => day.value !== null);
  const reading = row => `${row.date} · ${row.value === null ? '无食物明细'
    : '累计 ' + row.value + ' 类' + (row.groups.length ? ' · 新增' + row.groups.join('、') : '')}`;
  return chartWithReadout(`<div class="health-bar-heading">本周累计食物组</div>
    <div class="health-day-bars" role="group" aria-label="按日期查看食物组覆盖">
      ${days.map((row, index) => `<button type="button" class="health-bar-day" ${StatsManager.chartReadingAttributes(reading(row), index === current)}>
        <span class="health-bar-space health-food-bar">${row.value === null ? '' :
          `<span class="health-food-bar-label">${row.value}</span><i style="height:${row.value * 10}%"></i>`}</span>
        <small>${row.date.slice(5)}</small>
      </button>`).join('')}
    </div>
    ${groups.length ? `<p class="health-food-frequency">已覆盖 ${groups.map(row => row.group).join('、')}</p>` : ''}`,
  reading(days[current]));
}

function bodyTrack({ label, unit, value, previous, baseline }) {
  const values = [{ label: '本次', value, className: 'body-current' },
    { label: '同秤上次', value: previous, className: 'body-previous' },
    { label: '个人基线', value: baseline, className: 'body-baseline' }].filter(item => Number.isFinite(item.value));
  const min = Math.min(...values.map(item => item.value));
  const max = Math.max(...values.map(item => item.value));
  const position = n => min === max ? 50 : 5 + (n - min) / (max - min) * 90;
  const unitValue = n => healthNumber(n) + (unit === 'kg' ? ' kg' : unit);
  return `<div class="health-body-label"><span>${label}</span><strong>${unitValue(value)}</strong></div>
    ${values.length > 1 ? `<div class="health-body-track" aria-hidden="true">
      ${values.map(item => `<i class="${item.className}" style="inset-inline-start:${position(item.value)}%"></i>`).join('')}
    </div><dl class="health-nutrition-rows">${values.map(item => `<div class="health-nutrition-row">
      <dt class="health-body-legend ${item.className}">${item.label}</dt><dd>${unitValue(item.value)}</dd>
    </div>`).join('')}</dl>` : ''}`;
}

function renderChart(card) {
  const { chart, date } = card;
  switch (chart.type) {
    case 'value':
      return `<div class="health-number-chart"><strong>${healthNumber(chart.points[0].weight)}</strong> 公斤 <time>${date}</time></div>`;
    case 'points':
    case 'line':
      return chartWithReadout(StatsManager.buildWeightSvg(chart.points, { today: date, baseline: chart.baseline, interactive: true }),
        `${date} · ${numberUnit(chart.points.at(-1).weight, '公斤')}`);
    case 'comparison': {
      const max = Math.max(...chart.pairs.map(pair => pair.value));
      return `<div class="health-pair-chart">${chart.pairs.map(pair => `<div>
        <span>${pair.label}</span><time>${escapeHtml(pair.date)}</time><strong>${pair.value} <small>次</small></strong>
        <span class="health-meter" aria-hidden="true"><i style="width:${pair.value / max * 100}%"></i></span>
      </div>`).join('')}</div>`;
    }
    case 'bars':
      return activityChart(chart);
    case 'foodVariety':
      return foodVarietyChart(chart);
    case 'foodCoverage':
      return foodCoverageChart(chart);
    case 'bodyTrack':
      return bodyTrack(chart);
    default:
      return nutritionChart(chart);
  }
}

export function renderHealthCard(card, today) {
  const label = card.kind === 'body' ? '体成分' : HEALTH_CATEGORIES[card.category];
  const dateLabel = card.date === today ? '今天 · ' + today.slice(5) : card.date.slice(5);
  const id = escapeHtml(card.id).replace(/"/g, '&quot;');
  return `<article class="health-card health-card-${card.category}" data-health-id="${id}">
    <header class="health-card-meta"><span class="health-card-icon"><svg class="ico" aria-hidden="true"><use href="#icon-${icons[card.category]}"/></svg></span>
      <span>${label}</span><time datetime="${card.date}">${dateLabel}</time></header>
    <h3>${escapeHtml(card.title)}</h3>
    <p>${escapeHtml(card.description)}</p>
    <div class="health-chart" data-chart-type="${card.chart.type}">${renderChart(card)}</div>
    <div class="health-card-actions">
      <details><summary>查看依据 <svg class="ico" aria-hidden="true"><use href="#icon-chevron-down"/></svg></summary>
        <ul>${card.evidence.map(line => `<li>${escapeHtml(line)}</li>`).join('')}</ul>
      </details>
      <button class="health-ask" type="button" data-health-action="ask">问轻伴 <svg class="ico" aria-hidden="true"><use href="#icon-send"/></svg></button>
    </div>
  </article>`;
}

export function renderHealthStatus(cards, errors) {
  return Object.entries(HEALTH_CATEGORIES).map(([kind, label]) => {
    if (errors[kind]) return `<div><span>${label}记录读取失败</span><button class="btn" type="button" data-health-action="retry">重试</button></div>`;
    if (cards.some(card => card.category === kind)) return '';
    return `<div><span>近 30 天暂无${label}动态</span><button class="btn" type="button" data-health-action="${kind}">${initials[kind]}</button></div>`;
  }).join('');
}

export function selectChartReading(event) {
  const element = event.target.closest?.('[data-chart-reading], svg');
  const plot = element?.closest('[data-health-plot]');
  if (!plot) return false;
  const points = [...plot.querySelectorAll('[data-chart-reading]')];
  let target = event.target.closest('[data-chart-reading]');
  if (!target && event.type === 'click') {
    let distance = Infinity;
    for (const point of points) {
      const box = point.getBoundingClientRect();
      const offset = Math.hypot(event.clientX - box.left - box.width / 2, event.clientY - box.top - box.height / 2);
      if (offset < distance) {
        target = point;
        distance = offset;
      }
    }
  }
  if (!target) return false;
  let selected = target;
  if (event.type === 'keydown') {
    const index = points.indexOf(target);
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (step !== undefined) selected = points[Math.max(0, Math.min(points.length - 1, index + step))];
    else if (event.key === 'Home') selected = points[0];
    else if (event.key === 'End') selected = points.at(-1);
    else if (event.key !== 'Enter' && event.key !== ' ') return false;
    event.preventDefault();
    selected.focus();
  }
  for (const point of points) {
    point.setAttribute('aria-pressed', String(point === selected));
    point.setAttribute('tabindex', point === selected ? '0' : '-1');
  }
  plot.querySelector('output').textContent = selected.dataset.chartReading;
  return true;
}
