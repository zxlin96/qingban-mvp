import { StatsManager } from './stats-manager.js';
import { foodName, parseMealFoods } from './diet-food-record.js';
import { FOOD_GROUPS as COVERAGE_GROUPS, classifyFood, loadFoodCatalog } from './food-catalog.js';
export { parseMealFoods } from './diet-food-record.js';

const FOOD_GROUPS = ['主食', '蛋白质', '蔬菜', '水果', '饮品', '零食加餐'];
const FOOD_TYPES_PATH = 'rules/food-types.md';
const shift = StatsManager._shiftDate;

function foodGroupIndex(md) {
  const groups = new Map();
  let group = '';
  for (const line of (md || '').split(/\r?\n/)) {
    const heading = /^#{1,3}\s+(.+)$/.exec(line.trim());
    if (heading) group = FOOD_GROUPS.includes(heading[1].trim()) ? heading[1].trim() : '';
    const item = /^\s*[-*]\s+(.+)$/.exec(line);
    if (!group || !item) continue;
    const name = foodName(item[1]);
    if (!name) continue;
    groups.set(name, groups.has(name) && groups.get(name) !== group ? null : group);
  }
  return groups;
}

function countsByFood(days) {
  const counts = new Map();
  for (const { names } of days) {
    for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  return counts;
}

export function buildDietInsight(date, logs, foodTypes, { compare = true } = {}) {
  const start = shift(date, -6);
  const previousStart = shift(date, -13);
  const unique = new Map(logs.filter(row => row.date >= previousStart && row.date <= date)
    .map(row => [row.date, [...new Set(row.names)]]));
  const days = [...unique].filter(([, names]) => names.length).map(([day, names]) => ({ date: day, names }))
    .sort((a, b) => b.date.localeCompare(a.date));
  const recent = days.filter(row => row.date >= start);
  if (recent.length < 2) return null;
  const previous = days.filter(row => row.date < start);
  const foods = countsByFood(recent);
  const ranked = [...foods].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN'));
  const top = ranked[0];
  // 两段至少各三天，且记录天数接近时，才呈现只在本期出现的名称。
  const comparable = compare && recent.length >= 3 && previous.length >= 3 && Math.abs(recent.length - previous.length) <= 1;
  const earlier = comparable ? countsByFood(previous) : null;
  const newNames = comparable ? [...foods.keys()].filter(name => !earlier.has(name)) : [];
  const groupIndex = foodGroupIndex(foodTypes);
  const groupCounts = new Map();
  for (const name of foods.keys()) {
    const group = groupIndex.get(name) || '未分类';
    groupCounts.set(group, (groupCounts.get(group) ?? 0) + 1);
  }
  const groups = [...FOOD_GROUPS, '未分类'].filter(name => groupCounts.has(name))
    .map(label => ({ label, count: groupCounts.get(label) }));
  const title = newNames.length
    ? `${newNames.length} 种食物只在本期出现`
    : top[1] >= 3 ? `${top[0]}在 ${top[1]} 个记录日里出现`
    : `近 7 天记了 ${foods.size} 种食物`;
  const examples = newNames.length ? `包括${newNames.slice(0, 3).join('、')}`
    : top[1] >= 3 ? `近 7 天共记录 ${foods.size} 种` : '';
  const coverage = comparable ? `本期 ${recent.length} 天 · 上期 ${previous.length} 天有明细`
    : `${recent.length}/7 天有食物明细`;
  return {
    title,
    description: [coverage, examples].filter(Boolean).join(' · '),
    question: `帮我回顾 ${start} 到 ${date} 的饮食，看看食物搭配有什么变化。`,
    chart: {
      type: 'foodVariety', total: foods.size, groups, foods: ranked.slice(0, 4),
      repeated: newNames.length && top[1] >= 3 ? { name: top[0], days: top[1] } : null
    },
    evidence: [
      '按餐食日志中的名称去重。菜品按记录的名称计数。',
      ...recent.map(row => `${row.date} · ${row.names.join('、')}`),
      ...(comparable ? previous.map(row => `对照 ${row.date} · ${row.names.join('、')}`) : [])
    ],
    facts: {
      start, end: date, daysWithFoodDetails: recent.length, distinctFoodNames: foods.size, groups,
      mostRepeated: { name: top[0], days: top[1] },
      ...(comparable && { previousStart, previousEnd: shift(date, -7), previousDaysWithFoodDetails: previous.length,
        currentOnlyFoodCount: newNames.length, examples: newNames.slice(0, 6) })
    },
    paths: [
      ...(comparable ? days : recent).map(row => `diet/${row.date}.md`),
      ...(groups.some(group => group.label !== '未分类') ? [FOOD_TYPES_PATH] : [])
    ]
  };
}

export async function loadDietInsight(fm, date) {
  const dates = Array.from({ length: 14 }, (_, index) => shift(date, -index));
  const [foodTypes, ...documents] = await Promise.allSettled([
    fm.readFile(FOOD_TYPES_PATH),
    ...dates.map(day => fm.readFile(`diet/${day}.md`))
  ]);
  const logs = dates.map((day, i) => ({
    date: day, names: parseMealFoods(documents[i].value ?? '')
  }));
  return buildDietInsight(date, logs, foodTypes.value, { compare: documents.every(result => result.status === 'fulfilled') });
}

export function weekStart(date) {
  const weekday = new Date(date + 'T00:00:00').getDay();
  return shift(date, -((weekday + 6) % 7));
}

export function buildWeeklyDietInsight(start, end, records, catalog) {
  const seen = new Map();
  const namesByDay = new Map(records.filter(row => row.date >= start && row.date <= end && row.names.length).map(row => [row.date, row.names]));
  const chartDays = [];
  const evidence = [];
  for (let date = start; date <= end; date = shift(date, 1)) {
    const names = namesByDay.get(date);
    if (!names) {
      chartDays.push({ date, value: null, groups: [] });
      continue;
    }
    const groups = [...new Set(names.map(name => classifyFood(name, catalog)).filter(Boolean))];
    const added = groups.filter(group => !seen.has(group));
    for (const group of added) seen.set(group, date);
    chartDays.push({ date, value: seen.size, groups: added });
    evidence.push(`${date} · ${names.join('、')}${added.length ? ' · 本周新增 ' + added.join('、') : ''}`);
  }
  if (!namesByDay.size) return null;
  const foods = countsByFood([...namesByDay.values()].map(names => ({ names })));
  const common = [...foods].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-CN')).slice(0, 3);
  const groups = COVERAGE_GROUPS.filter(group => seen.has(group)).map(group => ({ group, firstDate: seen.get(group) }));
  return {
    id: 'diet-variety:' + start,
    title: seen.size ? `这周记录覆盖了 ${seen.size} 类食物` : '这周已记下食物明细',
    description: [`${start.slice(5)} 至 ${end.slice(5)}有 ${namesByDay.size} 天食物明细。`,
      groups.length ? `已经记录到${groups.slice(0, 4).map(item => item.group).join('、')}。` : '可在依据中查看已记录的菜品。'].join(''),
    question: `帮我回顾 ${start} 到 ${end} 的食物搭配，哪些食物组有明确记录？`,
    chart: { type: 'foodCoverage', days: chartDays, groups },
    evidence: [`共记录 ${foods.size} 种食物。每个已确认的食物组每周累计一次。`,
      ...common.map(([name, count]) => `${name} · ${count} 天有记录`), ...evidence],
    facts: { start, end, daysWithFoodDetails: namesByDay.size, distinctFoodNames: foods.size, countedGroups: groups, commonFoods: common },
    reference: { weekStart: start },
    paths: [...namesByDay.keys()].map(date => `diet/${date}.md`)
  };
}

export async function loadWeeklyDietInsights(fm, today, requestedWeek = null) {
  const currentWeek = weekStart(today);
  const first = requestedWeek ?? weekStart(shift(today, -29));
  if (first > today || (requestedWeek && first !== weekStart(first))) return [];
  const last = requestedWeek ? [shift(first, 6), today].sort()[0] : today;
  const dates = [];
  for (let date = first; date <= last; date = shift(date, 1)) dates.push(date);
  const [catalog, ...documents] = await Promise.allSettled([
    loadFoodCatalog(), ...dates.map(date => fm.readFile(`diet/${date}.md`))
  ]);
  const days = dates.map((date, i) => ({ date, names: parseMealFoods(documents[i].value) }));
  const weeks = [];
  for (let start = first; start <= last; start = shift(start, 7)) {
    const end = start < currentWeek ? shift(start, 6) : last;
    const insight = buildWeeklyDietInsight(start, end, days.filter(row => row.date >= start && row.date <= end), catalog.value);
    if (insight) weeks.push(insight);
  }
  return weeks;
}
