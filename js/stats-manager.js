// stats-manager.js
// 数据统计层 — 把 diet/*.md 与 BODY_METRICS.md 容错解析为结构化每日数据，供趋势面板与周报使用
// v1 策略：Markdown 是数据源（AI 写入），解析结果缓存到 .meta/daily-stats.json 侧车文件，
// 源文件未变化（按 updatedAt 签名）时直接命中缓存。历史数据零迁移，装上即可出图。
// v2 增强（record_metrics 双写）：AI 写 diet/*.md 的同时调用 record_metrics 工具提交结构化
// 数据到 .meta/metrics-manual.json，用于补齐饮食日志中缺失的每日统计字段。
// v3 增强（宏量营养素）：diet 文件与 record_metrics 均支持蛋白质/碳水/脂肪克数，趋势面板出
// 三大营养素堆叠图，周报数据段含宏量日均与「营养观察」缺口汇总（为补剂建议提供依据）。
// 图表数据只从 IndexedDB 读取，不注入系统提示词（避免破坏 KV Cache 前缀命中）。

import { DIET_FIBER_PATH, readDietFiberHistory, summarizeDietFiber } from './diet-fiber.js';
import { BODY_HISTORY_KEY, BODY_METRICS_KEY, bodyMetricValue, readBodyMeasurements } from './body-measurements.js';

const STATS_CACHE_KEY = '.meta/daily-stats.json';
const MANUAL_KEY = '.meta/metrics-manual.json';
const MEAL_NAMES = ['早餐', '午餐', '晚餐', '加餐', '夜宵', '零食'];
const NUTRIENTS = { protein: ['蛋白质', 'protein_g'], carbs: ['碳水', 'carbs_g'], fat: ['脂肪', 'fat_g'] };
const validMetric = value => Number.isFinite(value) && value >= 0 ? value : null;

export class StatsManager {
  constructor(fileManager) {
    this.fm = fileManager;
  }

  // ===== 解析器（纯函数，可单测）=====

  static median(values) {
    if (!values.length) return null;
    const sorted = [...values].sort((a, b) => a - b);
    return (sorted[Math.floor(sorted.length / 2)] + sorted[Math.ceil(sorted.length / 2) - 1]) / 2;
  }

  // 解析 BODY_METRICS.md 的体重趋势表 → [{ date: 'YYYY-MM-DD', weight }]
  // 表格行格式: | 07-06 | 80.5 | -1.5 |（日期为 MM-DD，年份按今天推算：未来的归上一年）
  static parseBodyMetrics(md, todayStr) {
    if (!md) return [];
    const rows = [];
    const re = /^\s*\|\s*(\d{2}-\d{2})\s*\|\s*(\d+(?:\.\d+)?)\s*(?:kg|公斤)?\s*\|/gm;
    let m;
    while ((m = re.exec(md)) !== null) {
      rows.push({ md: m[1], weight: parseFloat(m[2]) });
    }
    const [ty, tm, td] = todayStr.split('-');
    const todayMD = `${tm}-${td}`; // MM-DD
    const year = parseInt(ty);
    const byDate = new Map();
    for (const r of rows) {
      const y = r.md > todayMD ? year - 1 : year;
      byDate.set(`${y}-${r.md}`, r.weight); // 同日多条取最后一次
    }
    return [...byDate.entries()]
      .map(([date, weight]) => ({ date, weight }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }

  // 解析单个 diet/YYYY-MM-DD.md → { total, meals, protein, carbs, fat } 或 null（无热量数据时）
  // 模板: 分餐段 "## 早餐" + "- 估算热量: ~450 kcal" + "- 估算营养: 蛋白质~15g / 碳水~60g / 脂肪~10g"；
  //       "## 当日汇总" + "- 总估算热量/总蛋白质/总碳水/总脂肪"。宏量缺失时为 null（历史数据容错）
  static parseDietMd(md, { includeSummary = false } = {}) {
    if (!md) return null;
    const num = (s) => {
      const m = s.match(/估算热量[:：]\s*[~≈约]?\s*(\d+(?:\.\d+)?)\s*(?:k?cal|千卡|大卡)/i);
      return m ? parseFloat(m[1]) : null;
    };
    // 容错提取营养素克数：匹配 "总蛋白质: ~75g"、"蛋白质~15g"、"碳水: 60克" 等写法
    const macroNum = (sec, label) => {
      const field = label.endsWith('碳水') ? label + '(?:化合物)?' : label;
      const m = sec.match(new RegExp(`${field}\\s*[：:]?\\s*[~≈约]?\\s*(\\d+(?:\\.\\d+)?)\\s*(?:g|克)`, 'i'));
      return m ? parseFloat(m[1]) : null;
    };

    const meals = [];
    const summary = { total: null, protein: null, carbs: null, fat: null };
    const mealTotals = { protein: null, carbs: null, fat: null };
    const sections = md.split(/^##\s+/m);
    for (const sec of sections) {
      const title = sec.split('\n')[0].trim();
      if (title.startsWith('当日汇总')) {
        const tm = sec.match(/总估算热量[:：]\s*[~≈约]?\s*(\d+(?:\.\d+)?)\s*(?:k?cal|千卡|大卡)/i);
        summary.total = tm ? validMetric(Number(tm[1])) : null;
        for (const [key, [label]] of Object.entries(NUTRIENTS)) summary[key] = validMetric(macroNum(sec, '总' + label));
        continue;
      }
      if (MEAL_NAMES.some((n) => title.includes(n))) {
        let recorded = validMetric(num(sec)) !== null;
        for (const [key, [label]] of Object.entries(NUTRIENTS)) {
          const value = validMetric(macroNum(sec, label));
          if (value !== null) {
            mealTotals[key] = (mealTotals[key] ?? 0) + value;
            recorded = true;
          }
        }
        if (recorded) meals.push(title);
      }
    }

    const result = { total: summary.total, meals };
    for (const key of Object.keys(NUTRIENTS)) {
      result[key] = summary[key] ?? (mealTotals[key] === null ? null : Math.round(mealTotals[key]));
    }
    if (!meals.length && [result.total, result.protein, result.carbs, result.fat].every(value => value === null)) return null;
    return includeSummary ? { ...result, summary } : result;
  }

  // ===== 缓存与数据获取 =====

  async getDailyStats(force = false, { partial = false } = {}) {
    const all = await this.fm.listFiles();
    const dietFiles = all.filter((f) => /^diet\/\d{4}-\d{2}-\d{2}\.md$/.test(f.path));
    const metricsFile = all.find((f) => f.path === 'BODY_METRICS.md');
    const manualFile = all.find((f) => f.path === MANUAL_KEY);
    const fiberFile = all.find(f => f.path === DIET_FIBER_PATH);
    const bodyFile = all.find(f => f.path === BODY_HISTORY_KEY);
    const signature = JSON.stringify({
      v: 6,
      diet: dietFiles.map((f) => `${f.path}:${f.updatedAt}:${f.size}`).sort(),
      metrics: metricsFile ? metricsFile.updatedAt : '',
      manual: manualFile ? manualFile.updatedAt : '',
      fiber: fiberFile ? `${fiberFile.updatedAt}:${fiberFile.size}` : '',
      body: bodyFile ? `${bodyFile.updatedAt}:${bodyFile.size}` : '',
    });

    if (!force) {
      const cached = await this._readCache();
      if (cached && cached.signature === signature) return { weights: cached.weights, calories: cached.calories };
    }

    const [manual, fiberHistory] = await Promise.all([this._loadManual(), this._loadFiberHistory()]);
    const [weightResult, calorieResult] = await Promise.allSettled([
      this._readWeights(manual),
      this._readCalories(dietFiles, manual, fiberHistory)
    ]);
    const errors = {};
    if (weightResult.status === 'rejected') errors.weight = weightResult.reason;
    if (calorieResult.status === 'rejected') errors.diet = calorieResult.reason;
    const weights = weightResult.value ?? [];
    const calories = calorieResult.value ?? [];
    if (Object.keys(errors).length) {
      if (!partial) throw errors.weight ?? errors.diet;
      return { weights, calories, errors };
    }
    await this.fm.writeFile(STATS_CACHE_KEY, JSON.stringify({
      signature, updatedAt: new Date().toISOString(), weights, calories,
    })).catch(() => {});
    return { weights, calories };
  }

  async getCaloriesDay(date, { includeSources = false } = {}) {
    const path = `diet/${date}.md`;
    const [md, manual, fiberHistory] = await Promise.all([this.fm.readFile(path), this._loadManual(), this._loadFiberHistory()]);
    const parsed = StatsManager.parseDietMd(md, { includeSummary: true });
    const structured = manual[date];
    const fiber = summarizeDietFiber(md, fiberHistory, date);
    const daily = StatsManager.attachDietFiber(StatsManager.mergeCaloriesDay(parsed, structured), fiber);
    if (!includeSources || !daily) return daily;
    const sources = parsed ? [path] : [];
    const fields = [['total', 'total'], ...Object.entries(NUTRIENTS).map(([key, [, field]]) => [key, field])];
    if (fields.some(([key, field]) => parsed?.summary[key] == null && validMetric(structured?.[field]) !== null)
        || daily.meals.some(meal => !parsed?.meals.includes(meal))) sources.push(MANUAL_KEY);
    if (fiber?.legacy && !sources.includes(path)) sources.push(path);
    if (fiber?.meals.length) sources.push(path, DIET_FIBER_PATH);
    return { ...daily, sources: [...new Set(sources)] };
  }

  static attachDietFiber(day, fiber) {
    if (!fiber) return day;
    return { ...(day ?? { total: null, meals: [], protein: null, carbs: null, fat: null }), fiber };
  }

  async _loadFiberHistory() {
    try { return readDietFiberHistory(await this.fm.readFile(DIET_FIBER_PATH)); }
    catch { return {}; }
  }

  async _readCalories(dietFiles, manual, fiberHistory) {
    const calories = [];
    const dates = new Set(Object.keys(manual).filter(date => /^\d{4}-\d{2}-\d{2}$/.test(date)));
    for (const f of dietFiles) {
      const date = f.path.slice(5, 15);
      dates.delete(date);
      const md = await this.fm.readFile(f.path);
      const parsed = StatsManager.parseDietMd(md, { includeSummary: true });
      const merged = StatsManager.attachDietFiber(StatsManager.mergeCaloriesDay(parsed, manual[date]), summarizeDietFiber(md, fiberHistory, date));
      if (merged) calories.push({ date, ...merged });
    }
    for (const date of dates) {
      const merged = StatsManager.mergeCaloriesDay(null, manual[date]);
      if (merged) calories.push({ date, ...merged });
    }
    return calories.sort((a, b) => a.date.localeCompare(b.date));
  }

  async _readWeights(manual) {
    const [md, raw] = await Promise.all([this.fm.readFile(BODY_METRICS_KEY), this.fm.readFile(BODY_HISTORY_KEY).catch(() => null)]);
    let measurements = [];
    try { measurements = readBodyMeasurements(raw, md); } catch { /* 保留 Markdown 统计 */ }
    return StatsManager.mergeWeights(md, measurements, manual, this._today());
  }

  static mergeWeights(md, measurements, manual, today) {
    const byDate = new Map(StatsManager.parseBodyMetrics(md, today).map(row => [row.date, { ...row, source: BODY_METRICS_KEY }]));
    const latest = new Map();
    for (const row of measurements) {
      if (bodyMetricValue(row, 'weightKg') === null) continue;
      const existing = latest.get(row.date);
      if (!existing || (row.measuredAt || '') >= (existing.measuredAt || '')) latest.set(row.date, row);
    }
    for (const row of latest.values()) {
      const weight = bodyMetricValue(row, 'weightKg');
      const existing = byDate.get(row.date);
      if (row.source === 'report' || !existing || (row.report && Math.abs(existing.weight - weight) <= 0.1)) {
        byDate.set(row.date, { date: row.date, weight, source: BODY_HISTORY_KEY });
      }
    }
    // 双写体重：BODY_METRICS 表缺失的日期用 record_metrics 提交的体重补齐
    for (const [date, day] of Object.entries(manual)) {
      if (Number.isFinite(day?.weight) && day.weight > 0 && /^\d{4}-\d{2}-\d{2}$/.test(date) && !byDate.has(date)) {
        byDate.set(date, { date, weight: day.weight, source: MANUAL_KEY });
      }
    }
    return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  }

  // ===== record_metrics 结构化双写（v2，v3 加宏量营养素）=====

  // 提交某日的结构化热量/宏量营养素/体重数据，写入 .meta/metrics-manual.json（事实数据，不随缓存重建丢失）
  // 同日同餐同名同热量去重；total/protein_g/carbs_g/fat_g 缺省按餐次求和；weight 可单独提交
  async recordMetrics({ date, meals, total, weight, protein_g, carbs_g, fat_g }, todayStr) {
    const cleanMeals = (Array.isArray(meals) ? meals : [])
      .filter((m) => m && typeof m.name === 'string' && m.name.trim())
      .map((m) => {
        const o = { name: m.name.trim(), kcal: Number(m.kcal) };
        for (const k of ['protein_g', 'carbs_g', 'fat_g']) {
          const v = Number(m[k]);
          if (Number.isFinite(v) && v > 0) o[k] = Math.round(v * 10) / 10;
        }
        return o;
      })
      .filter((m) => Number.isFinite(m.kcal) && m.kcal > 0);
    const hasWeight = typeof weight === 'number' && Number.isFinite(weight) && weight > 0;

    if (cleanMeals.length === 0 && !hasWeight) {
      return { success: false, message: '没有有效的餐次热量或体重数据，未记录' };
    }

    const dateStr = /^\d{4}-\d{2}-\d{2}$/.test(date || '') ? date : (todayStr || this._today());
    const data = await this._loadManual();
    const day = data[dateStr] || { meals: [] };

    for (const m of cleanMeals) {
      const dup = day.meals.find((x) => x.name === m.name && Math.abs(x.kcal - m.kcal) < 0.01);
      if (!dup) day.meals.push(m);
    }
    const sum = day.meals.reduce((s, m) => s + m.kcal, 0);
    day.total = (typeof total === 'number' && Number.isFinite(total) && total > 0)
      ? Math.round(total)
      : (sum > 0 ? Math.round(sum) : null);
    // 宏量日汇总：显式传入优先，缺省按餐次求和
    const sumMacro = (k) => day.meals.reduce((s, m) => s + (m[k] || 0), 0);
    const dayMacro = (val, k) => {
      if (typeof val === 'number' && Number.isFinite(val) && val > 0) return Math.round(val);
      const s = sumMacro(k);
      return s > 0 ? Math.round(s) : null;
    };
    day.protein_g = dayMacro(protein_g, 'protein_g');
    day.carbs_g = dayMacro(carbs_g, 'carbs_g');
    day.fat_g = dayMacro(fat_g, 'fat_g');
    if (hasWeight) day.weight = weight;
    day.updatedAt = new Date().toISOString();

    data[dateStr] = day;
    await this.fm.writeFile(MANUAL_KEY, JSON.stringify(data));
    return { success: true, date: dateStr, meals: day.meals, total: day.total, weight: day.weight || null, protein_g: day.protein_g, carbs_g: day.carbs_g, fat_g: day.fat_g };
  }

  async _loadManual() {
    try {
      const raw = await this.fm.readFile(MANUAL_KEY);
      const d = raw ? JSON.parse(raw) : {};
      return (d && typeof d === 'object' && !Array.isArray(d)) ? d : {};
    } catch {
      return {};
    }
  }

  // 明确的当日汇总优先，结构化记录补齐缺项，其后才使用各餐估算的兼容汇总。
  // mdDay: { total, meals, protein, carbs, fat } | null；manualDay: { meals: [{name, kcal, protein_g...}], total, protein_g... } | undefined
  static mergeCaloriesDay(mdDay, manualDay) {
    const { summary, ...fallback } = mdDay ?? {};
    const manualMeals = Array.isArray(manualDay?.meals) ? manualDay.meals.map(meal => meal?.name).filter(name => typeof name === 'string' && name) : [];
    const manualHasData = manualMeals.length > 0 || ['total', ...Object.values(NUTRIENTS).map(([, field]) => field)]
      .some(key => validMetric(manualDay?.[key]) > 0);
    if (!manualHasData) return mdDay ? fallback : null;
    const value = (key, manualKey) => validMetric(summary?.[key])
      ?? validMetric(manualDay?.[manualKey]) ?? validMetric(fallback[key]);
    return {
      total: value('total', 'total'),
      meals: [...new Set([...(fallback.meals ?? []), ...manualMeals])],
      ...Object.fromEntries(Object.entries(NUTRIENTS).map(([key, [, field]]) => [key, value(key, field)]))
    };
  }

  static nutritionAverages(calories) {
    const recorded = calories.filter(row => [row.protein, row.carbs, row.fat].some(value => value > 0)
      || row.total > 0 || row.meals?.length);
    return Object.fromEntries(Object.keys(NUTRIENTS).map(key => {
      const values = recorded.map(row => validMetric(row[key])).filter(value => value !== null);
      return [key, { days: values.length, average: values.length
        ? Math.round(values.reduce((sum, value) => sum + value, 0) / values.length) : null }];
    }));
  }

  _readCache() {
    // 读缓存失败/损坏时静默重建
    return this.fm.readFile(STATS_CACHE_KEY).then((raw) => {
      if (!raw) return null;
      try {
        const data = JSON.parse(raw);
        return Array.isArray(data.weights) && Array.isArray(data.calories) ? data : null;
      } catch (_) {
        return null;
      }
    });
  }

  _today() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  // ===== 图表生成（纯函数，返回 SVG 字符串，颜色走 CSS 变量跟随主题）=====

  // 体重图：动态卡按实际记录数量选点图或折线，长间隔保留断点。
  static buildWeightSvg(weights, { days = 30, today = null, interactive = false, baseline = null } = {}) {
    const W = 340, H = 150, L = 40, R = 18, T = 14, B = 24;
    const end = today || weights?.at(-1)?.date || this._todayStatic();
    const start = this._shiftDate(end, -(days - 1));
    const points = (weights || []).filter(row => /^\d{4}-\d{2}-\d{2}$/.test(row.date) && row.date >= start
      && row.date <= end && Number.isFinite(row.weight) && row.weight > 0)
      .sort((a, b) => a.date.localeCompare(b.date));
    if (!points.length) return '<div class="trend-empty">近 30 天暂无体重记录</div>';

    const values = points.map(point => point.weight);
    if (Number.isFinite(baseline)) values.push(baseline);
    const pad = Math.max(0.2, (Math.max(...values) - Math.min(...values)) * 0.1);
    const min = Math.min(...values) - pad, max = Math.max(...values) + pad;
    const t0 = Date.parse(start), span = Math.max(86400000, Date.parse(end) - t0);
    const x = date => (L + (Date.parse(date) - t0) / span * (W - L - R)).toFixed(1);
    const y = value => (T + (max - value) / (max - min) * (H - T - B)).toFixed(1);
    const last = points.at(-1);
    const first = points[0];
    const segments = [];
    for (const point of points) {
      if (!segments.length || (interactive && Date.parse(point.date) - Date.parse(segments.at(-1).at(-1).date) > 7 * 86400000)) segments.push([]);
      segments.at(-1).push(point);
    }
    const lines = interactive && points.length < 3 ? '' : segments.filter(segment => segment.length > 1).map(segment =>
      `<polyline points="${segment.map(point => x(point.date) + ',' + y(point.weight)).join(' ')}" fill="none" stroke="var(--accent3)" stroke-width="2.2" stroke-linejoin="round"/>`).join('');
    const dots = points.map(point => {
      const label = `${point.date} · ${point.weight} 公斤`;
      const dot = `<circle class="health-weight-dot" cx="${x(point.date)}" cy="${y(point.weight)}" r="3.2" fill="var(--accent3)"/>`;
      if (!interactive) return dot;
      return `<g ${StatsManager.chartReadingAttributes(label, point === last)}>
        <circle cx="${x(point.date)}" cy="${y(point.weight)}" r="11" fill="transparent"/>${dot}</g>`;
    }).join('');
    const marker = Number.isFinite(baseline)
      ? `<path d="M${L} ${y(baseline)} H${W - R}" stroke="var(--accent2)" stroke-dasharray="4 4"><title>近期中位数 ${baseline} 公斤</title></path>`
      : '';
    return `<svg viewBox="0 0 ${W} ${H}" class="trend-svg" role="group" aria-label="体重记录，单位公斤">
      ${[max, (min + max) / 2, min].map(value => `<path d="M${L} ${y(value)} H${W - R}" stroke="var(--rule)" stroke-dasharray="3 3"/>
        <text x="4" y="${Number(y(value)) + 4}" class="trend-axis">${value.toFixed(1)}</text>`).join('')}
      ${marker}${lines}${dots}
      ${interactive ? '' : `<text x="${x(last.date)}" y="${Number(y(last.weight)) - 8}" text-anchor="end" class="trend-val">${last.weight}kg</text>`}
      <text x="${L}" y="${H - 6}" class="trend-axis">${start.slice(5)}</text>
      <text x="${W - R}" y="${H - 6}" text-anchor="end" class="trend-axis">${end.slice(5)}</text>
    </svg><div class="trend-caption">共 ${points.length} 次记录 · ${first.date} 至 ${last.date}</div>`;
  }

  // 读数由调用方用已校验的日期和数值组装。
  static chartReadingAttributes(label, selected) {
    return `role="button" tabindex="${selected ? 0 : -1}" aria-pressed="${selected}" aria-label="${label}" data-chart-reading="${label}"`;
  }

  static chartDateControl(svg, label, { interactive, selected, cx, slot, height }) {
    if (!interactive) return svg;
    return `<g ${this.chartReadingAttributes(label, selected)}>
      <rect class="health-trend-hit" x="${cx - slot / 2}" width="${slot}" height="${height}" fill="transparent"/>${svg}</g>`;
  }

  // 热量柱状图 — 最近 days 天（含无记录的日期占位）
  static buildCaloriesSvg(calories, { days = 7, today = null, goal = 0, interactive = false } = {}) {
    const W = 340, H = 160, L = 40, R = 14, T = 16, B = 24;
    const iw = W - L - R, ih = H - T - B;
    const end = today || this._todayStatic();
    const dayList = [];
    for (let i = days - 1; i >= 0; i--) dayList.push(this._shiftDate(end, -i));
    const map = new Map((calories || []).map((c) => [c.date, c]));
    const rows = dayList.map((d) => ({ date: d, ...(map.get(d) || { total: null, meals: [] }) }));
    const recorded = rows.filter(r => validMetric(r.total) !== null);
    const hasAny = recorded.length > 0;
    if (!hasAny) {
      return '<div class="trend-empty">近 7 天暂无饮食记录，说「午餐吃了…」即可自动记录</div>';
    }
    const maxVal = Math.max(2000, goal, ...recorded.map(r => r.total)) * 1.1;
    const slot = iw / days;
    const bw = Math.min(34, slot * 0.6);
    const bars = rows.map((r, i) => {
      const cx = L + slot * i + slot / 2;
      const wrap = svg => this.chartDateControl(svg, validMetric(r.total) === null ? `${r.date} · 无饮食记录`
        : `${r.date} · 已记录约 ${r.total} 千卡`, { interactive, selected: i === days - 1, cx, slot, height: H });
      if (validMetric(r.total) === null) {
        return wrap(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - 2).toFixed(1)}" width="${bw.toFixed(1)}" height="2" fill="var(--rule)" rx="1"><title>${r.date} 无记录</title></rect>
          <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
      }
      const h = Math.max(2, ((r.total / maxVal) * ih));
      const color = goal > 0 && r.total > goal ? 'var(--accent2)' : 'var(--accent)';
      const mealCount = Array.isArray(r.meals) ? r.meals.length : 0;
      return wrap(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="${color}"><title>${r.date} 约${r.total} kcal · 已记录 ${mealCount} 餐</title></rect>
        <text x="${cx.toFixed(1)}" y="${(T + ih - h - 4).toFixed(1)}" text-anchor="middle" class="trend-val">${Math.round(r.total)}</text>
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
    }).join('');
    const goalLine = goal > 0
      ? `<line x1="${L}" y1="${(T + ih - (goal / maxVal) * ih).toFixed(1)}" x2="${W - R}" y2="${(T + ih - (goal / maxVal) * ih).toFixed(1)}" stroke="var(--accent2)" stroke-dasharray="4 3"/><text x="4" y="${(T + ih - (goal / maxVal) * ih + 4).toFixed(1)}" class="trend-axis">目标</text>`
      : '';
    return `<svg viewBox="0 0 ${W} ${H}" class="trend-svg" preserveAspectRatio="xMidYMid meet">
  <line x1="${L}" y1="${(T + ih / 2).toFixed(1)}" x2="${W - R}" y2="${(T + ih / 2).toFixed(1)}" stroke="var(--rule)" stroke-dasharray="2 4" stroke-opacity="0.6"/>
  <text x="4" y="${(T + ih / 2 + 4).toFixed(1)}" class="trend-axis">${Math.round(maxVal / 2)}</text>
  ${goalLine}
  ${bars}
</svg>
<div class="trend-caption">日均约 ${Math.round(recorded.reduce((sum, row) => sum + row.total, 0) / recorded.length)} kcal · 有记录 ${recorded.length} 天</div>`;
  }

  // 三大营养素堆叠柱状图 — 最近 days 天（自下而上：碳水/脂肪/蛋白质，单位 g）
  // weightKg 可选：传入时 caption 附蛋白质建议区间（减脂期 1.2~1.6g/kg 体重）
  static buildMacroSvg(calories, { days = 7, today = null, weightKg = null, interactive = false } = {}) {
    const W = 340, H = 160, L = 34, R = 14, T = 16, B = 24;
    const iw = W - L - R, ih = H - T - B;
    const end = today || this._todayStatic();
    const dayList = [];
    for (let i = days - 1; i >= 0; i--) dayList.push(this._shiftDate(end, -i));
    const map = new Map((calories || []).map((c) => [c.date, c]));
    const rows = dayList.map((d) => ({ date: d, ...(map.get(d) || {}) }));
    const hasAny = rows.some((r) => r.protein != null || r.carbs != null || r.fat != null);
    if (!hasAny) {
      return '<div class="trend-empty">暂无营养素数据，记录饮食后自动估算蛋白质/碳水/脂肪</div>';
    }
    const maxVal = Math.max(150, ...rows.map((r) => (r.protein || 0) + (r.carbs || 0) + (r.fat || 0))) * 1.05;
    const slot = iw / days;
    const bw = Math.min(34, slot * 0.6);
    const bars = rows.map((r, i) => {
      const cx = L + slot * i + slot / 2;
      const readings = Object.entries(NUTRIENTS).map(([key, [label]]) => label + (validMetric(r[key]) === null ? '未记录' : '约 ' + r[key] + ' 克'));
      const wrap = svg => this.chartDateControl(svg, `${r.date} · ${readings.join(' · ')}`,
        { interactive, selected: i === days - 1, cx, slot, height: H });
      const p = r.protein || 0, c = r.carbs || 0, f = r.fat || 0;
      if (!p && !c && !f) {
        return wrap(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - 2).toFixed(1)}" width="${bw.toFixed(1)}" height="2" fill="var(--rule)" rx="1"><title>${r.date} 无营养数据</title></rect>
          <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
      }
      const hC = (c / maxVal) * ih, hF = (f / maxVal) * ih, hP = (p / maxVal) * ih;
      const yC = T + ih - hC, yF = yC - hF, yP = yF - hP;
      const seg = (y, h, color, label, val, topRound) => (h < 1.5 ? '' :
        `<rect x="${(cx - bw / 2).toFixed(1)}" y="${y.toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="${topRound ? 3 : 0}" fill="${color}"><title>${r.date} ${label}约${Math.round(val)}g</title></rect>`);
      return wrap(`${seg(yC, hC, 'var(--accent)', '碳水', c)}${seg(yF, hF, 'var(--accent2)', '脂肪', f)}${seg(yP, hP, 'var(--accent3)', '蛋白质', p, true)}
        <text x="${cx.toFixed(1)}" y="${(yP - 4).toFixed(1)}" text-anchor="middle" class="trend-val">${Math.round(p + c + f)}g</text>
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
    }).join('');
    const averages = StatsManager.nutritionAverages(rows);
    const avg = key => averages[key].average === null ? '未记录' : averages[key].average + 'g';
    const goalHint = weightKg > 0 ? ` · 蛋白目标 ${(weightKg * 1.2).toFixed(0)}~${(weightKg * 1.6).toFixed(0)}g` : '';
    return `<svg viewBox="0 0 ${W} ${H}" class="trend-svg" preserveAspectRatio="xMidYMid meet">
  ${bars}
</svg>
<div class="trend-caption"><span class="lg lg-p">蛋白质</span> <span class="lg lg-f">脂肪</span> <span class="lg lg-c">碳水</span> · 日均 蛋白${avg('protein')} / 碳水${avg('carbs')} / 脂肪${avg('fat')}${goalHint}<br>有效天数 蛋白质 ${averages.protein.days} · 碳水 ${averages.carbs.days} · 脂肪 ${averages.fat.days}</div>`;
  }

  // 打卡热力图 — 最近 days 天（7 列 × N 行，颜色深浅 = 当日打卡条数）
  static buildHabitHeatmap(checkinsByDate, { days = 28, today = null, interactive = false } = {}) {
    const W = 340, GAP = 8, T = 6;
    const rows = Math.ceil(days / 7);
    // 格子尺寸按画布宽度反推并水平居中铺满卡片（v3.6.0 旧版 11px 格子仅占画布 30%，挤在左上角）
    const CELL = Math.floor((W - 2 * 10 - 6 * GAP) / 7);
    const gridW = 7 * CELL + 6 * GAP;
    const L = Math.round((W - gridW) / 2);
    const H = T + rows * CELL + (rows - 1) * GAP + 10;
    const end = today || this._todayStatic();
    const dayList = [];
    for (let i = days - 1; i >= 0; i--) dayList.push(this._shiftDate(end, -i));
    const countMap = new Map(Object.entries(checkinsByDate || {}));
    const rects = dayList.map((d, i) => {
      const row = Math.floor(i / 7), col = i % 7;
      const x = L + col * (CELL + GAP), y = T + row * (CELL + GAP);
      const n = countMap.get(d) || 0;
      const opacity = n === 0 ? 0 : n === 1 ? 0.35 : n === 2 ? 0.65 : 1;
      // 零打卡格必须与卡片底色（.trend-box 的 --bg3）可区分：v3.22.2 及之前两者同为 --bg3，
      // 无打卡数据时整卡空白，无法区分「没打卡」和「数据读取坏了」（v3.22.3）
      const fill = n === 0 ? 'var(--bg2)' : 'var(--accent)';
      const control = interactive ? ' ' + this.chartReadingAttributes(`${d} · ${n} 次打卡`, i === days - 1) : '';
      return `<rect x="${x}" y="${y}" width="${CELL}" height="${CELL}" rx="6" fill="${fill}"${n ? ` fill-opacity="${opacity}"` : ''}${control}><title>${d}：${n} 次打卡</title></rect>`;
    }).join('');
    // 图注带窗口内累计次数：数据没读出来时「共 0 次打卡」一目了然
    const total = dayList.reduce((s, d) => s + (countMap.get(d) || 0), 0);
    const caption = total > 0
      ? `最近 ${days} 天 · 共 ${total} 次打卡 · 颜色越深当日打卡越多`
      : `最近 ${days} 天 · 暂无打卡记录`;
    return `<svg viewBox="0 0 ${W} ${H}" class="trend-svg" preserveAspectRatio="xMidYMid meet">${rects}</svg>
<div class="trend-caption">${caption}</div>`;
  }

  // 汇总某习惯列表 + 打卡记录 → 每日打卡次数 map（热力图输入）
  // 容错（v3.22.3）：.meta/habit-checkins.json 可被 AI write_file 误写成 {习惯ID: [记录]} 形状，
  // 旧版 for...of 直接抛 TypeError 且被上层吞掉 → 热力图整卡空白无从排查；此处拍平聚合并 warn
  static aggregateCheckinCounts(checkins) {
    let list = checkins;
    if (list && !Array.isArray(list) && typeof list === 'object') {
      console.warn('[热力图] habit-checkins.json 不是数组（疑似被误写为对象映射），按对象值拍平聚合');
      list = Object.values(list).flat();
    }
    if (!Array.isArray(list)) {
      if (list != null) console.warn('[热力图] habit-checkins.json 数据类型异常: ' + typeof list + '，按无数据处理');
      list = [];
    }
    const map = {};
    for (const c of list) {
      if (!c || !c.date) continue;
      map[c.date] = (map[c.date] || 0) + 1;
    }
    return map;
  }

  // 运动消耗柱状图 — 最近 days 天（输入 exerciseManager.getWeekSummary(days).days：[{date, count, min, km, kcal}]）
  // kcal 柱 + caption 周总消耗/总距离/活跃天数（v3.22.0 运动板块）
  static buildExerciseSvg(exerciseDays, { days = 7, today = null, interactive = false } = {}) {
    const W = 340, H = 160, L = 40, R = 14, T = 16, B = 24;
    const iw = W - L - R, ih = H - T - B;
    const end = today || this._todayStatic();
    const dayList = [];
    for (let i = days - 1; i >= 0; i--) dayList.push(this._shiftDate(end, -i));
    const map = new Map((exerciseDays || []).map((d) => [d.date, d]));
    const rows = dayList.map((d) => ({ date: d, ...(map.get(d) || { count: 0, min: 0, km: 0, kcal: 0 }) }));
    if (!rows.some(r => r.count > 0)) {
      return '<div class="trend-empty">暂无运动记录，运动面板一键记录或对话说「走了3公里」即可</div>';
    }
    const activeDays = rows.filter((r) => r.count > 0).length;
    if (!rows.some(r => (r.estimatedCount ?? r.kcal) > 0)) {
      return `<div class="trend-empty">近 ${days} 天活跃 ${activeDays} 天，训练时长未记录，暂无消耗估算</div>`;
    }
    const maxVal = Math.max(150, ...rows.map((r) => r.kcal)) * 1.1;
    const slot = iw / days;
    const bw = Math.min(34, slot * 0.6);
    const bars = rows.map((r, i) => {
      const cx = L + slot * i + slot / 2;
      const reading = `${r.date} · ${r.estimatedCount || r.kcal ? '估算消耗约 ' + r.kcal + ' 千卡'
        : r.count ? '有运动记录，暂无消耗估算' : '无运动记录'}`;
      const wrap = svg => this.chartDateControl(svg, reading, { interactive, selected: i === days - 1, cx, slot, height: H });
      if (!r.kcal) {
        const info = r.estimatedCount ? '估算消耗约 0 kcal' : r.count ? '有运动记录，暂无消耗估算' : '无运动记录';
        return wrap(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - 2).toFixed(1)}" width="${bw.toFixed(1)}" height="2" fill="var(--rule)" rx="1"><title>${r.date} ${info}</title></rect>
          <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
      }
      const h = Math.max(2, ((r.kcal / maxVal) * ih));
      return wrap(`<rect x="${(cx - bw / 2).toFixed(1)}" y="${(T + ih - h).toFixed(1)}" width="${bw.toFixed(1)}" height="${h.toFixed(1)}" rx="3" fill="var(--accent3)"><title>${r.date} ${r.count}次 ${r.min}分钟${r.km > 0 ? ` ${r.km}km` : ''} ~${r.kcal}kcal</title></rect>
        <text x="${cx.toFixed(1)}" y="${(T + ih - h - 4).toFixed(1)}" text-anchor="middle" class="trend-val">${Math.round(r.kcal)}</text>
        <text x="${cx.toFixed(1)}" y="${H - 6}" text-anchor="middle" class="trend-axis">${r.date.slice(5)}</text>`);
    }).join('');
    const totalKcal = rows.reduce((s, r) => s + r.kcal, 0);
    const totalKm = Math.round(rows.reduce((s, r) => s + r.km, 0) * 10) / 10;
    return `<svg viewBox="0 0 ${W} ${H}" class="trend-svg" preserveAspectRatio="xMidYMid meet">
  <line x1="${L}" y1="${(T + ih / 2).toFixed(1)}" x2="${W - R}" y2="${(T + ih / 2).toFixed(1)}" stroke="var(--rule)" stroke-dasharray="2 4" stroke-opacity="0.6"/>
  <text x="4" y="${(T + ih / 2 + 4).toFixed(1)}" class="trend-axis">${Math.round(maxVal / 2)}</text>
  ${bars}
</svg>
<div class="trend-caption">周消耗 ~${totalKcal} kcal · ${totalKm > 0 ? `总距离 ${totalKm} km · ` : ''}活跃 ${activeDays}/${days} 天</div>`;
  }

  // 周报的数据摘要段（供提示词嵌入）。macroNotes 可选：近 7 天 diet 文件中的「营养观察」行汇总
  // exerciseText 可选（v3.22.0）：ExerciseManager.buildWeeklySummaryText 生成的近 7 天运动明细
  static buildWeeklyDataSection(weights, calories, habitSummary, endDate, macroNotes = '', exerciseText = '', petText = '') {
    const start = this._shiftDate(endDate, -6);
    const cal = calories.filter((c) => c.date >= start && c.date <= endDate);
    const wt = weights.filter((w) => w.date >= start && w.date <= endDate);
    const calStr = cal.map((c) => `${c.date}：约${c.total !== null ? Math.round(c.total) : '?'}kcal${c.meals.length ? `（${c.meals.join('、')}）` : ''}`).join('\n') || '（无记录）';
    const wtStr = wt.map((w) => `${w.date}：${w.weight}kg`).join('\n') || '（无记录）';
    const averages = StatsManager.nutritionAverages(cal);
    const macroStr = Object.values(averages).some(value => value.days)
      ? Object.entries(NUTRIENTS).map(([key, [label]]) => {
        const { average, days } = averages[key];
        return days ? `- ${label}日均约 ${average}g · 有记录 ${days}/7 天` : `- ${label}未记录`;
      }).join('\n')
      : '（无营养素记录）';
    return `## 近 7 天热量摄入
${calStr}

## 近 7 天三大营养素
${macroStr}

## 近 7 天营养观察（每日按食物组记录的缺口）
${macroNotes || '（无记录）'}

## 近 7 天运动记录（时长/距离/估算消耗）
${exerciseText || '（本周无运动记录）'}

## 近 7 天体重记录
${wtStr}

## 近 7 天习惯打卡
${habitSummary || '（无记录）'}

## 宠物本周（用户虚拟宠物的动态，可自然带过）
${petText || '（本周宠物无动态）'}`;
  }

  // 日期平移（纯函数）
  static _shiftDate(dateStr, deltaDays) {
    const d = new Date(`${dateStr}T00:00:00`);
    d.setDate(d.getDate() + deltaDays);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  static _todayStatic() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }
}
