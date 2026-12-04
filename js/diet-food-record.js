const mealHeading = /早餐|午餐|晚餐|加餐|夜宵|零食|午饭|晚饭|早饭/;
const uncertain = /待记录|待确认|未记录|未知|不详|不确定|疑似|可能|没吃|没喝|未吃|未喝|计划|暂无|未食用|^无(?:$|[（(])/;
const portion = /\s*(?:约|~|×|x)?\s*(?:\d+(?:\.\d+)?(?:\/\d+)?|[半一两二三四五六七八九十]+)\s*(?:千克|公斤|毫升|kg|ml|克|g|个|份|杯|碗|块|片|根|颗|口|勺|盘|盒|袋|只|瓶)\s*$/i;
const foodParts = /(?:[^、，,；;（）()]+|\([^)]*\)|（[^）]*）)+/g;

export function foodName(text) {
  if (typeof text !== 'string') return '';
  const item = text.normalize('NFKC').replace(/[*_\x60]/g, '').trim();
  if (!item || uncertain.test(item)) return '';
  const name = item.replace(/\s*\([^)]*\)\s*$/, '').replace(portion, '').trim();
  return /^[\p{L}\d][\p{L}\d\s·+\-]{0,29}$/u.test(name) && /\p{L}/u.test(name) ? name : '';
}

export const foodKey = name => name.normalize('NFKC').toLowerCase().replace(/\s+/g, '');

function splitFoodLine(line) {
  return (line.match(foodParts) ?? []).map(foodName);
}

export function recordedFoodPortion(meal, name) {
  const key = foodKey(name);
  let portionFound = false;
  for (const line of meal.signature.split('\n')) {
    const field = /^(?:[-*]\s+)?(食物(?:名称|明细)?|(?:估算|大致)?分量)[：:]\s*(.+)$/.exec(line);
    if (!field) continue;
    for (const part of field[2].normalize('NFKC').match(foodParts) ?? []) {
      const value = part.trim().replace(/\(([^()]*)\)$/, ' $1');
      const amount = portion.exec(value);
      if (!amount) continue;
      const named = foodName(value.slice(0, amount.index));
      const same = named ? foodKey(named) === key : meal.foods.length === 1 && !field[1].startsWith('食物');
      if (!same) continue;
      portionFound = true;
      const mass = /(?:^|[^\d/])(\d+(?:\.\d+)?)\s*(kg|千克|公斤|g|克)\s*$/i.exec(amount[0]);
      if (mass) return { grams: Number(mass[1]) * (/^(?:kg|千克|公斤)$/i.test(mass[2]) ? 1000 : 1) };
    }
  }
  return portionFound ? { grams: null } : null;
}

export function readDietMeals(md) {
  if (typeof md !== 'string') return [];
  const meals = [];
  const occurrences = new Map();
  let meal = null;
  let inMeal = false;
  for (const raw of md.split(/\r?\n/)) {
    const line = raw.replace(/\*\*/g, '').trim();
    const heading = /^(#{1,3})\s+(.+)$/.exec(line);
    if (heading) {
      const [, level, title] = heading;
      const actualMeal = level.length >= 2 && mealHeading.test(title) && !uncertain.test(title) && !/汇总|建议|备选/.test(title);
      if (actualMeal) {
        const occurrence = (occurrences.get(title) ?? 0) + 1;
        occurrences.set(title, occurrence);
        meal = { heading: title, occurrence, foods: [], ingredients: [], incomplete: false, lines: [] };
        meals.push(meal);
        inMeal = true;
      } else if (level.length < 3 || uncertain.test(title) || /汇总|建议|备选/.test(title)) {
        inMeal = false;
      }
      continue;
    }
    if (!inMeal || !line) continue;
    meal.lines.push(line);
    const field = /^(?:[-*]\s+)?(食物(?:名称|明细)?|食材|明确食材)[：:]\s*(.+)$/.exec(line);
    if (!field) continue;
    const names = splitFoodLine(field[2]);
    if (field[1].startsWith('食物')) {
      meal.incomplete ||= names.some(name => !name);
      meal.foods.push(...names.filter(Boolean));
    } else {
      meal.ingredients.push(...names.filter(Boolean));
    }
  }
  return meals.map(({ lines, ...data }) => ({ ...data, signature: lines.join('\n') }));
}

export function parseMealFoods(md) {
  return [...new Set(readDietMeals(md).flatMap(meal => [...meal.foods, ...meal.ingredients]))];
}
