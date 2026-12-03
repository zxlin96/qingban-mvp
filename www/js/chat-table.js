import { renderInlineMarkdown } from './md-render.js';

export const CHAT_TABLE = /^[ \t]*\|[^\r\n]*\|[ \t]*(?:\r?\n[ \t]*\|[^\r\n]*\|[ \t]*)+/gm;

const LABELS = { protein: '蛋白质', carbs: '碳水', fat: '脂肪' };
const FORMAT_NUMBER = new Intl.NumberFormat('zh-CN', { maximumFractionDigits: 2 });
const TOTAL_ROW = /^(?:本餐)?(?:合计|总计|总量|总和)(?:\([^()]*\))?$/;

function inline(value) {
  return renderInlineMarkdown(value).replace(/\[([^\]]+)\]\((https?:\/\/[^\s()<>"\x00-\x1f]+)\)/gi,
    '<a href="$2" target="_blank" rel="noopener" class="md-link">$1</a>');
}

function splitRow(line) {
  return line.trim().slice(1, -1).split(/(?<!\\)\|/).map(value => value.trim().replace(/\\\|/g, '|'));
}

function plain(text = '') {
  return text.replace(/\*\*|__|`/g, '').trim().normalize('NFKC');
}

function nutritionColumn(header) {
  const name = plain(header).replace(/\([^()]*\)/g, '').replace(/\s*(?:kcal|千卡|大卡|千焦|kJ|克|g|%)$/i, '').trim();
  if (/^(?:食物|食材|菜品)(?:名称)?$|^(?:菜名|食物\/菜品|菜品\/食物)$/.test(name)) return 'food';
  if (/^(?:估算|单项|单份|参考)?(?:热量|能量|卡路里)$/.test(name)) return 'energy';
  if (/^(?:估计|估算|实际)?(?:分量|份量|食用量|重量|克重)$/.test(name)) return 'portion';
  if (/^蛋白(?:质)?$/.test(name)) return 'protein';
  if (/^碳水(?:化合物)?$/.test(name)) return 'carbs';
  if (name === '脂肪') return 'fat';
  return null;
}

function nutritionNumber(raw, key, header) {
  if (/%|千焦|\bkj\b/i.test(plain(header))) return null;
  const match = plain(raw).match(/^(约|~|≈)?\s*(\d+(?:\.\d+)?)\s*(kcal|千卡|大卡|g|克)?(?:\s*\(\s*原[^()]*\))?$/i);
  if (!match) return null;
  const unit = match[3]?.toLowerCase();
  if (unit && (key === 'energy' ? !['kcal', '千卡', '大卡'].includes(unit) : !['g', '克'].includes(unit))) return null;
  const number = Number(match[2]);
  return Number.isFinite(number) ? { number, approximate: !!match[1] } : null;
}

function rollup(rows, totalRow, index, key, header) {
  if (totalRow?.[index]) return nutritionNumber(totalRow[index], key, header);
  const values = rows.map(row => nutritionNumber(row[index], key, header));
  if (values.some(value => !value)) return null;
  const number = values.reduce((sum, value) => sum + value.number, 0);
  return Number.isFinite(number) ? { number, approximate: values.some(value => value.approximate) } : null;
}

function formatValue(value) {
  return (value.approximate ? '约 ' : '') + FORMAT_NUMBER.format(value.number);
}

function renderMealCard(headers, rows) {
  const columns = headers.map(nutritionColumn);
  const food = columns.indexOf('food');
  const energy = columns.indexOf('energy');
  const portion = columns.indexOf('portion');
  const macroKeys = Object.keys(LABELS).filter(key => columns.includes(key));
  if (food < 0 || energy < 0 || (portion < 0 && !macroKeys.length) || rows.some(row => !row[food] || row.length > headers.length)) return null;

  const totals = rows.filter(row => TOTAL_ROW.test(plain(row[food])));
  const items = rows.filter(row => !totals.includes(row));
  if (!items.length) return null;
  const hasSubtotals = items.some(row => /小计/.test(plain(row[food])));
  const totalRow = totals.length === 1 ? totals[0] : null;
  const measure = key => {
    if (totals.length > 1 || (hasSubtotals && !totalRow?.[columns.indexOf(key)])) return null;
    const index = columns.indexOf(key);
    return rollup(items, totalRow, index, key, headers[index]);
  };

  const totalEnergy = measure('energy');
  const macroSummary = macroKeys.map(key => {
    const value = measure(key);
    return value ? `<div><dt>${LABELS[key]}</dt><dd>${formatValue(value)} 克</dd></div>` : '';
  }).join('');

  const summary = totalEnergy
    ? `<div class="meal-energy"><strong>${formatValue(totalEnergy)}</strong><span>千卡</span></div>`
    : '<div class="meal-caption">餐食营养</div>';
  const caption = totalEnergy ? '<div class="meal-caption">表内热量合计</div>' : '';
  const detail = rows.map(row => {
    const nutrients = headers.map((label, index) =>
      index === food || index === portion || index === energy || !row[index]
        ? '' : `<div><dt>${inline(label)}</dt><dd>${inline(row[index])}</dd></div>`).join('');
    const energyLabel = /(?:kcal|千卡|大卡|kJ|千焦)/i.test(row[energy] || '') ? '' : `${inline(headers[energy])} `;
    return `<li><div class="meal-dish">${inline(row[food])}${row[portion] ? `<span>${inline(row[portion])}</span>` : ''}</div>`
      + (row[energy] ? `<div class="meal-dish-energy">${energyLabel}${inline(row[energy])}</div>` : '')
      + (nutrients ? `<dl class="meal-nutrients">${nutrients}</dl>` : '') + '</li>';
  }).join('');

  return '<section class="meal-card" aria-label="餐食营养">'
    + summary + caption + (macroSummary ? `<dl class="meal-nutrients">${macroSummary}</dl>` : '')
    + '<details class="meal-details"><summary><span class="meal-show">查看 ' + items.length
    + ' 项食物明细</span><span class="meal-hide">收起食物明细</span>'
    + '<svg class="ico" aria-hidden="true"><use href="#icon-chevron-down"/></svg></summary>'
    + `<ul class="meal-items">${detail}</ul></details></section>`;
}

export function renderChatTable(markdown, { mealCards = false } = {}) {
  const [heading, divider, ...body] = markdown.split(/\r?\n/);
  if (!divider) return null;
  const headers = splitRow(heading);
  const dividers = splitRow(divider);
  if (dividers.length !== headers.length || !dividers.every(value => /^:?-{2,}:?$/.test(value))) return null;
  const rows = body.map(splitRow).filter(row => row.some(Boolean));
  const meal = mealCards && rows.length ? renderMealCard(headers, rows) : null;
  if (meal) return meal;

  const width = rows.reduce((max, row) => Math.max(max, row.length), headers.length);
  while (headers.length < width) headers.push('');
  return '<div class="md-table-scroll" role="region" aria-label="表格，可横向滚动" tabindex="0">'
    + '<table class="md-table"><thead><tr>' + headers.map(value => `<th scope="col">${inline(value)}</th>`).join('')
    + '</tr></thead><tbody>' + rows.map(row =>
      '<tr>' + headers.map((_, index) => `<td>${inline(row[index] ?? '')}</td>`).join('') + '</tr>').join('')
    + '</tbody></table></div>';
}
