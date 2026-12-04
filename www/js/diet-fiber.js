import { foodName, foodKey, readDietMeals, recordedFoodPortion } from './diet-food-record.js';
import { loadFoodCatalog, lookupFood } from './food-catalog.js';

export const DIET_FIBER_PATH = '.meta/diet-fiber.json';
const nonnegative = value => Number.isFinite(value) && value >= 0;
const round = value => Number(value.toFixed(3));

export function readDietFiberHistory(raw) {
  if (!raw) return {};
  const data = JSON.parse(raw);
  if (!data || Array.isArray(data) || typeof data !== 'object') throw new Error('膳食纤维记录格式无效');
  return data;
}

function labelAmount(item, evidence, grams) {
  const text = typeof item.label_text === 'string' ? item.label_text.trim() : '';
  if (!text || text.length > 180 || typeof evidence !== 'string' || !nonnegative(item.label_fiber_g)) return null;
  const index = evidence.indexOf(text);
  if (index < 0) return null;
  const context = evidence.slice(Math.max(0, index - 18), index + text.length + 18).normalize('NFKC');
  const quote = text.normalize('NFKC');
  const amount = /(?:膳食纤维|fiber)\s*[:：为]?\s*(\d+(?:\.\d+)?)\s*(?:g|克)/i.exec(quote)
    ?? /(\d+(?:\.\d+)?)\s*(?:g|克)\s*(?:膳食纤维|fiber)/i.exec(quote);
  if (!amount || Number(amount[1]) !== item.label_fiber_g) return null;
  const per100 = /(?:每\s*100\s*(?:g|克)|\/\s*100\s*(?:g|克))/i;
  if (per100.test(context)) {
    if (!per100.test(quote)) return null;
    return grams !== null && item.label_fiber_g <= 100 ? round(item.label_fiber_g * grams / 100) : null;
  }
  if (/(?:每\s*份|\/\s*份)/.test(context)) return null;
  return item.label_fiber_g;
}

function fiberItem(item, original, meal, catalog, evidence) {
  const portion = recordedFoodPortion(meal, original);
  const weight = portion?.grams ?? item.grams;
  const grams = portion && Number.isFinite(weight) && weight > 0 && weight <= 10000 ? weight : null;
  const label = labelAmount(item, evidence, grams);
  if (label !== null && (grams === null || label <= grams)) {
    return { name: original, min: label, max: label, source: 'label', basis: item.label_text.trim() };
  }
  if (grams === null) return null;
  const known = lookupFood(catalog, { name: original, preparation: item.preparation, grams });
  if (known?.matched && known.fiberGrams !== null) {
    return { name: original, min: known.fiberGrams, max: known.fiberGrams, source: known.source,
      sample: known.name, sampleId: known.id, version: known.sourceVersion, grams, per100: known.fiberPer100g };
  }
  const { estimated_min_g: min, estimated_max_g: max } = item;
  if (grams !== item.grams || (!meal.ingredients.length && /套餐|杂烩|便当|沙拉|拼盘|什锦|(?:手工|自制).*饼/.test(original))) return null;
  if (!nonnegative(min) || !Number.isFinite(max) || max <= min || max > grams) return null;
  return { name: original, min: round(min), max: round(max), source: 'ai', grams };
}

export async function recordDietFiber(fm, date, proposed, evidence = '', catalogProvider = loadFoodCatalog) {
  if (!Array.isArray(proposed) || !proposed.length || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return null;
  const catalog = await catalogProvider().catch(() => null);
  const path = `diet/${date}.md`;
  let saved = 0;
  let omitted = 0;
  await fm.updateFiles([path, DIET_FIBER_PATH], current => {
    if (!current[path]) return {};
    const parsed = readDietMeals(current[path]);
    const history = readDietFiberHistory(current[DIET_FIBER_PATH]);
    const table = new Map((Array.isArray(history[date]) ? history[date] : []).filter(old => parsed.some(meal =>
      meal.heading === old.heading && meal.occurrence === old.occurrence && meal.signature === old.signature))
      .map(meal => [JSON.stringify([meal.heading, meal.occurrence]), meal]));
    for (const record of proposed.slice(0, 12)) {
      if (typeof record?.heading !== 'string') continue;
      const matching = parsed.filter(meal => meal.heading === record.heading.trim());
      const meal = record.occurrence == null
        ? matching.length === 1 ? matching[0] : null
        : matching.find(entry => entry.occurrence === record.occurrence);
      if (!meal || !Array.isArray(record.items)) { omitted++; continue; }
      const requested = new Map(record.items.slice(0, 25).filter(item => foodName(item?.name))
        .map(item => [foodKey(foodName(item.name)), item]));
      const names = [...new Map(meal.foods.map(name => [foodKey(name), name])).values()];
      const items = names.flatMap(name => {
        const item = requested.get(foodKey(name));
        const next = item && fiberItem(item, name, meal, catalog, evidence);
        return next ? [next] : [];
      });
      const key = JSON.stringify([meal.heading, meal.occurrence]);
      if (items.length) {
        const merged = new Map((table.get(key)?.items ?? []).map(item => [foodKey(item.name), item]));
        const sourceRank = { ai: 1, usda: 2, tfda: 2, label: 3 };
        for (const item of items) {
          const name = foodKey(item.name);
          if (sourceRank[item.source] >= (sourceRank[merged.get(name)?.source] ?? 0)) merged.set(name, item);
        }
        table.set(key, { heading: meal.heading, occurrence: meal.occurrence, signature: meal.signature, items: [...merged.values()] });
      } else if (!table.has(key)) omitted++;
      saved += items.length;
    }
    if (!table.size && !history[date]) return {};
    history[date] = [...table.values()];
    return { [DIET_FIBER_PATH]: JSON.stringify(history) };
  });
  return { saved, omitted };
}

export function summarizeDietFiber(md, history, date) {
  const stored = history[date];
  if (!Array.isArray(stored) && !String(md ?? '').includes('总膳食纤维')) return null;
  const meals = readDietMeals(md);
  const rows = Array.isArray(stored) ? stored : [];
  const entries = [];
  for (const meal of meals) {
    const history = rows.find(row => row.heading === meal.heading && row.occurrence === meal.occurrence && row.signature === meal.signature);
    if (!history || !Array.isArray(history.items)) continue;
    const items = history.items.filter(item => nonnegative(item.min) && nonnegative(item.max) && item.max >= item.min);
    if (!items.length) continue;
    const names = new Set(items.map(item => foodKey(item.name)));
    const complete = !meal.incomplete && meal.foods.length > 0 && meal.foods.every(name => names.has(foodKey(name)));
    entries.push({ heading: meal.heading, items, complete });
  }
  if (!entries.length) {
    // 已有的日志可提供明确日汇总。该日期一旦有结构化版本，改餐后只使用仍匹配的证据。
    if (Array.isArray(stored)) return null;
    const daily = (md || '').split(/^##\s+/m).filter(part => /^当日汇总/.test(part.trim())).at(-1);
    const match = /^\s*(?:-\s*)?(?:\*\*)?总膳食纤维(?:\*\*)?\s*[:：]\s*(?:~|约)?\s*(\d+(?:\.\d+)?)\s*(?:g|克)\s*$/mi.exec(daily || '');
    const value = Number(match?.[1]);
    return nonnegative(value) ? { min: value, max: value, complete: false, legacy: true, meals: [], totalMeals: meals.length } : null;
  }
  const items = entries.flatMap(meal => meal.items);
  return {
    min: round(items.reduce((sum, item) => sum + item.min, 0)),
    max: round(items.reduce((sum, item) => sum + item.max, 0)),
    totalMeals: meals.length,
    complete: entries.length === meals.length && entries.every(meal => meal.complete),
    rough: items.some(item => item.source === 'ai'), meals: entries
  };
}
