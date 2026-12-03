import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatManager } from '../js/chat-manager.js';
import { estimateTokens } from '../js/context-budget.js';
import { dailyMessages } from '../js/daily-memory.js';
import { collectDailyExperiences } from '../js/experience-memory.js';
import { IndexManager, moveDate } from '../js/index-manager.js';
import { LLMService } from '../js/llm-service.js';
import { OnDemandLoader } from '../js/on-demand-loader.js';
import { installWindowStub, mockFm } from './helpers.mjs';

const today = '2026-12-03';
const oldPath = 'chat/2026-10-25.md';
const oldChat = '# 2026-10-25 对话摘要\n\n## 用户\n那天聚餐吃多了，心里有点内疚。\n\n'
  + '## 轻伴\n先想想怎样舒服地回到自己的安排。\n\n## 用户\n后来我按原计划吃饭，慢慢回到了自己的节奏。\n';

test('旧版索引兼容，没点名也能找回一个月前的经历与后来做法', async () => {
  installWindowStub({}, { historyDays: 7, onDemandTokenBudget: 500 });
  const initial = { [oldPath]: oldChat, ['archive/' + oldPath]: oldChat };
  const rows = ['- archive/' + oldPath + ' — 归档文件'];
  for (let days = 1; days <= 60; days++) {
    const path = 'chat/' + moveDate(today, -days) + '.md';
    if (path === oldPath) continue;
    initial[path] = '## 用户\n今天洗了杯子。\n\n## 轻伴\n好的。';
    rows.push('- ' + path + ' — 对话');
  }
  initial['INDEX.md'] = rows.join('\n');
  const fm = mockFm(initial);
  const loader = new OnDemandLoader(new IndexManager(fm), fm);
  const result = await loader.loadForChat('今天吃多了，有点沮丧', today);
  assert.equal(result.sources.filter(source => source.experience).length, 1);
  assert.equal(result.sources[0].path, oldPath);
  assert.match(result.text, /2026-10-25 · 相关旧经历/);
  assert.match(result.text, /后来用户说：后来我按原计划吃饭，慢慢回到了自己的节奏/);
  assert.doesNotMatch(result.text, /洗了杯子/);
  assert.ok(estimateTokens(result.text) <= 500);
  assert.equal(fm.files.get(oldPath), oldChat);
  assert.equal(fm.files.get('INDEX.md'), initial['INDEX.md']);
});

test('只有助手建议、问句或更正后的旧说法时不当作经历，闲聊保持自然', async () => {
  installWindowStub();
  const fm = mockFm({
    [oldPath]: '## 用户\n想聊两句。\n\n## 轻伴\n用户说今天吃多了，已经完成了10次排水日。\n',
    'chat/2026-10-26.md': '## 用户\n昨天吃多了吗？\n\n## 轻伴\n只是个例子。\n\n## 用户\n聚餐吃多了怎么办\n',
    'chat/2026-10-27.md': '## 用户\n我今天吃多了。\n\n## 轻伴\n聊聊看。\n\n## 用户\n更正一下，我其实没有吃多。\n',
  });
  const index = new IndexManager(fm);
  await index.rebuildIndex();
  const loader = new OnDemandLoader(index, fm);
  const result = await loader.loadForChat('吃多了，有点沮丧', today);
  assert.equal(result.sources.some(source => source.experience), false);
  assert.doesNotMatch(result.text, /完成了10次|排水日/);
  const smallTalk = await loader.loadForChat('今天的云很好看', today);
  assert.equal(smallTalk.sources.some(source => source.experience), false);
});

test('腿酸能从现有运动日志找回匹配训练，跳过更新但部位无关的记录', async () => {
  installWindowStub();
  const fm = mockFm({
    'exercise/2026-11-30.md': '## 17:10 深蹲\n- 类型: 下肢训练\n- 时长: 30 分钟\n\n## 当日汇总\n- 总时长: 30 分钟',
    'exercise/2026-12-02.md': '## 卧推\n- 类型: 上肢训练\n- 时长: 45 分钟',
    'exercise/2026-10-25.md': '## 腿举\n- 类型: 下肢\n- 时长: 40 分钟',
  });
  const loader = new OnDemandLoader(new IndexManager(fm), fm);
  for (const text of ['腿还酸', '今天腿酸', '今天腿有点酸']) {
    const result = await loader.loadForChat(text, today);
    assert.equal(result.sources[0].path, 'exercise/2026-11-30.md');
    assert.match(result.text, /可能相关的训练记录[\s\S]*深蹲[\s\S]*30 分钟/);
    assert.doesNotMatch(result.text, /卧推|腿举|当日汇总/);
  }
});

test('每日只保存重要且有用户证据的经历，去重并排除助手话语与失实结果', () => {
  const messages = dailyMessages([
    { role: 'user', content: '今天吃多了，有点沮丧。' },
    { role: 'assistant', content: '你已经完成过10次排水日。' },
    { role: 'user', content: '后来我照常吃饭。' },
    { role: 'user', content: '今天吃多了，有点沮丧！' },
    { role: 'user', content: '记住，我家里的跑步机坏了。' },
    { role: 'user', content: '我换了工作，开始上夜班。' },
    { role: 'user', content: '今天天气不错。' },
  ]);
  const selected = collectDailyExperiences(messages, [{
    kind: 'eating',
    situation: { messageIndex: 0, quote: '今天吃多了，有点沮丧' },
    outcome: { messageIndex: 1, quote: '已经完成过10次排水日' },
  }, {
    kind: 'important',
    situation: { messageIndex: 6, quote: '今天天气不错。' },
  }]);
  assert.equal(selected.length, 3);
  assert.equal(selected[0].situation, '记住，我家里的跑步机坏了。');
  assert.equal(selected.filter(entry => entry.kinds.includes('eating')).length, 1);
  assert.match(JSON.stringify(selected), /后来我照常吃饭/);
  assert.doesNotMatch(JSON.stringify(selected), /10次|排水日|天气/);
});

test('模型离线时也能在正式日报保留重要证据，按原路径召回并使用预算', async () => {
  installWindowStub({}, { onDemandTokenBudget: 500 });
  const fm = mockFm({ [oldPath]: oldChat });
  const chat = new ChatManager(fm);
  await chat.saveDailySummary(undefined, [
    { role: 'user', content: '请记住，我从今天开始上夜班。' },
  ], '2026-11-01');
  assert.match(fm.files.get('chat/2026-11-01.md'), /experiences:.*我从今天开始上夜班/);
  assert.match(fm.files.get('INDEX.md'), /\[经历:schedule\]/);
  const index = new IndexManager(fm);
  const service = new LLMService(fm, {
    async chatStream(messages) {
      assert.match(messages[0].content, /相关旧经历[\s\S]*开始上夜班/);
      return { content: '可以接着聊以前的换班经验。' };
    },
  }, new OnDemandLoader(index, fm));
  await service.chatStream('这周又要上夜班了', [], { currentDate: today });
  assert.equal(service.lastRequest.sources[0].path, 'chat/2026-11-01.md');
  assert.equal(service.lastRequest.sources[0].experience, true);
  assert.ok(service.lastRequest.recalledTokens <= 500);
  assert.equal(fm.files.get(oldPath), oldChat);
});

test('用户明确要求记住的非预设话题跨天可查，优先于寒暄', async () => {
  installWindowStub();
  const fm = mockFm();
  const chat = new ChatManager(fm);
  await chat.saveDailySummary(undefined, [
    { role: 'user', content: '今天在路上看见一只猫。' },
    { role: 'user', content: '请记住，我的跑步机坏了。' },
  ], '2026-10-02');
  assert.match(fm.files.get('chat/2026-10-02.md'), /experiences:.*我的跑步机坏了/);
  assert.doesNotMatch(fm.files.get('chat/2026-10-02.md').match(/^experiences:.*$/m)[0], /看见一只猫/);
  const loader = new OnDemandLoader(new IndexManager(fm), fm);
  const result = await loader.loadForChat('我上次说我的跑步机怎么了？', today);
  assert.equal(result.sources[0].path, 'chat/2026-10-02.md');
  assert.match(result.text, /跑步机坏了/);
});
