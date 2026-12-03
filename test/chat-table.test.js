import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CHAT_TABLE, renderChatTable } from '../js/chat-table.js';

const header = '| 食物 | 分量 | 热量（kcal） | 蛋白质 | 碳水化合物 | 脂肪 |\n| --- | --- | ---: | ---: | ---: | ---: |';

test('餐食明细显示合计、宏量营养素及可展开的原值和更正说明', () => {
  const source = header + '\n| **去皮鸭腿** | 可食约 90 g | **~150 kcal（原 180）** | 16.5 g | 0 g | 8 g（原 11g） |\n| 小白菜 | ~80 g | ~60 kcal | 2 g | 3 g | 4.5 g |';
  assert.equal(source.match(CHAT_TABLE)?.[0], source);
  const html = renderChatTable(source, { mealCards: true });
  assert.match(html, /<strong>约 210<\/strong><span>千卡<\/span>/);
  assert.match(html, /<dt>蛋白质<\/dt><dd>18.5 克<\/dd>/);
  assert.match(html, /<dt>碳水<\/dt><dd>3 克<\/dd>/);
  assert.match(html, /<details class="meal-details"><summary><span class="meal-show">查看 2 项食物明细/);
  assert.match(html, /~150 kcal（原 180）/);
  assert.match(html, /8 g（原 11g）/);
  assert.match(html, /<dd>0 g<\/dd>/);
});

test('已有合计优先，数据缺失的列保持原位', () => {
  const source = header + '\n| 小米粥 | 240 ml | 120 | 4 g | | 1 g |\n| **本餐合计** | | 130 kcal | 5 g | | 2 g |';
  const html = renderChatTable(source, { mealCards: true });
  assert.match(html, /<strong>130<\/strong>/);
  assert.match(html, /<dt>蛋白质<\/dt><dd>5 克<\/dd>/);
  assert.doesNotMatch(html, /<dt>碳水(?:化合物)?<\/dt>/);
  assert.match(html, /<dt>脂肪<\/dt><dd>1 g<\/dd>/);
});

test('区间和不同单位的数值留在明细，避免用单个值冒充总热量', () => {
  const source = header + '\n| 炒面 | 1 份 | 300–400 kcal | 12 g | | 10 g |\n| 青菜 | 1 份 | 150 kJ | 1 g | 2 g | 0 g |';
  const html = renderChatTable(source, { mealCards: true });
  assert.doesNotMatch(html, /class="meal-energy"/);
  assert.match(html, /300–400 kcal/);
  assert.match(html, /150 kJ/);
});

test('流式阶段和普通表格可横向滚动，保留空格列、末行和安全链接', () => {
  const text = '| 项目 | 结果 | 参考 |\r\n| --- | --- | --- |\r\n| 甲\\|乙 | | [说明](https://example.org) |';
  const html = renderChatTable(text, { mealCards: true });
  assert.match(html, /class="md-table-scroll"/);
  assert.doesNotMatch(html, /class="meal-card"/);
  assert.match(html, /<td>甲\|乙<\/td><td><\/td><td><a href="https:\/\/example.org"/);
  assert.match(renderChatTable(header + '\n| A | 1 份 | 20 | | | |'), /md-table-scroll/);
  assert.equal(renderChatTable('| A |'), null);
});

test('餐食卡只把字段解释成安全内联文本', () => {
  const html = renderChatTable(header + '\n| <img src=x> | 1 份 | 42 kcal | | | |', { mealCards: true });
  assert.match(html, /&lt;img src=x&gt;/);
  assert.doesNotMatch(html, /<img/);
});
