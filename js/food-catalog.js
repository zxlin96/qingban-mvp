import { foodKey } from './diet-food-record.js';

export const FOOD_GROUPS = ['谷薯', '蔬菜', '水果', '豆制品', '乳制品', '蛋类', '禽肉', '畜肉', '鱼虾水产', '坚果种子'];
const namedGroups = {
  谷薯: ['米饭', '白米饭', '糙米饭', '燕麦', '燕麦片', '土豆', '马铃薯', '红薯', '地瓜', '玉米', '白米粥', '馒头', '小米粥'],
  蔬菜: ['西兰花', '胡萝卜', '青菜', '小白菜', '大白菜', '上海青', '生菜', '菠菜', '番茄', '西红柿', '黄瓜', '南瓜', '冬瓜', '洋葱'],
  水果: ['苹果', '橙子', '橙', '香蕉', '梨', '猕猴桃', '葡萄', '蓝莓', '草莓', '西瓜', '柚子'],
  豆制品: ['豆腐', '嫩豆腐', '豆浆', '无糖豆浆', '豆腐皮', '豆干', '豆腐干', '毛豆', '熟黑豆'],
  乳制品: ['牛奶', '纯牛奶', '酸奶', '奶酪', '全脂牛奶', '原味酸奶', '希腊酸奶'],
  蛋类: ['鸡蛋', '鸭蛋', '鹌鹑蛋', '煎鸡蛋', '水煮鸡蛋', '茶叶蛋', '煮鸡蛋'],
  禽肉: ['鸡胸肉', '鸡腿', '鸡翅', '鸡胸', '鸭腿', '鸭肉', '烤鸡胸肉', '去皮鸡腿'],
  畜肉: ['猪肉', '猪里脊肉', '猪排', '牛肉', '羊肉', '排骨', '牛排'],
  鱼虾水产: ['三文鱼', '鲈鱼', '鲫鱼', '鱼肉', '虾', '虾仁', '虾肉', '鱿鱼', '蟹肉'],
  坚果种子: ['杏仁', '核桃', '开心果', '腰果', '巴旦木', '花生', '南瓜子', '芝麻']
};
const groupAliases = new Map(Object.entries(namedGroups).flatMap(([group, names]) => names.map(name => [foodKey(name), group])));
let pendingCatalog;

export function makeFoodCatalog(rows, sources) {
  const byAlias = new Map();
  for (const [id, name, aliases, group, preparation, fiberPer100g, portionGrams, preferred] of rows) {
    const item = { id, name, group, preparation, fiberPer100g, portionGrams,
      source: id.startsWith('tfda:') ? 'tfda' : 'usda' };
    for (const alias of new Set([name, ...aliases].map(foodKey))) {
      const rank = preferred?.some(value => foodKey(value) === alias) ? 3 : foodKey(name) === alias ? 2 : 1;
      if (!byAlias.has(alias)) byAlias.set(alias, []);
      byAlias.get(alias).push({ item, rank });
    }
  }
  return { byAlias, sources };
}

export function loadFoodCatalog() {
  pendingCatalog ??= import('./food-catalog-data.js').then(({ FOOD_ROWS, FOOD_SOURCES }) => makeFoodCatalog(FOOD_ROWS, FOOD_SOURCES))
    .catch(error => { pendingCatalog = null; throw error; });
  return pendingCatalog;
}

export function classifyFood(name, catalog) {
  const key = foodKey(name);
  if (groupAliases.has(key)) return groupAliases.get(key);
  const rows = catalog?.byAlias.get(key) ?? [];
  const groups = new Set(rows.map(({ item }) => item.group));
  return groups.size === 1 ? [...groups][0] : null;
}

function explicitPreparation(name) {
  if (/^(?:香蕉|北蕉|橙子|甜橙|橙)$/.test(name)) return 'raw';
  if (/^(?:生|新鲜生)(?:[^姜]|$)/.test(name)) return 'raw';
  if (/^(?:熟|水煮|煮|蒸|清蒸|烤)/.test(name) || /(?:米饭|糙米饭|白饭)$/.test(name)) return 'cooked';
  return null;
}

export function lookupFood(catalog, { name, preparation, grams } = {}) {
  if (typeof name !== 'string' || !name.trim() || name.length > 80) return null;
  const all = catalog?.byAlias.get(foodKey(name)) ?? [];
  const form = ['raw', 'cooked', 'prepared'].includes(preparation) ? preparation : explicitPreparation(name.trim());
  const eligible = all.filter(({ item }) => form ? item.preparation === form : item.preparation === 'prepared');
  const candidates = (eligible.length ? eligible : all).slice(0, 5).map(({ item }) => ({
    id: item.id, name: item.name, preparation: item.preparation
  }));
  const preferredSource = eligible.some(({ item }) => item.source === 'tfda') ? 'tfda' : 'usda';
  const matching = eligible.filter(({ item }) => item.source === preferredSource);
  const rank = Math.max(0, ...matching.map(row => row.rank));
  const best = matching.filter(row => row.rank === rank);
  if (best.length !== 1) return { name, matched: false, candidates };
  const { item } = best[0];
  const hasPortion = Number.isFinite(grams) && grams > 0 && grams <= 10000;
  return { matched: true, ...item, query: name, sourceVersion: catalog.sources[item.source]?.version,
    fiberGrams: hasPortion ? Number((item.fiberPer100g * grams / 100).toFixed(3)) : null };
}
