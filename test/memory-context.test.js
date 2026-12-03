import { test } from 'node:test';
import assert from 'node:assert/strict';
import { ChatManager } from '../js/chat-manager.js';
import { estimateTokens } from '../js/context-budget.js';
import { historyDateRange, IndexManager, moveDate } from '../js/index-manager.js';
import { LLMService } from '../js/llm-service.js';
import { OnDemandLoader } from '../js/on-demand-loader.js';
import { installWindowStub, mockFm } from './helpers.mjs';

test('记账日锚点处理凌晨、周一和跨月', () => {
  const chat = new ChatManager(mockFm());
  assert.equal(chat.getEffectiveToday(new Date(2026, 11, 1, 3, 59)), '2026-11-30');
  assert.equal(chat.getEffectiveToday(new Date(2026, 11, 1, 4)), '2026-12-01');
  assert.deepEqual(historyDateRange('最近七天', '2026-12-03'),
    { start: '2026-11-27', end: '2026-12-03', strategy: 'recent_n_days' });
  assert.equal(historyDateRange('上周三', '2026-12-03').start, '2026-11-25');
  assert.equal(historyDateRange('本周', '2026-12-03').start, '2026-11-30');
  assert.deepEqual(historyDateRange('上个月', '2026-03-31'),
    { start: '2026-02-01', end: '2026-02-28', strategy: 'last_month' });
});

test('90 天存档只注入少量闲聊索引，按日期、运动、报告和关键词仍可召回', async () => {
  installWindowStub({}, { historyDays: 7, onDemandTokenBudget: 350 });
  const today = '2026-12-03';
  const fm = mockFm();
  for (let i = 0; i < 90; i++) {
    const date = moveDate(today, -i);
    fm.files.set('chat/' + date + '.md', '---\ndate: ' + date + '\ntopics: 午餐、通勤\n---\n\n## 摘要\n聊了午餐。');
    fm.files.set('diet/' + date + '.md', '## 午餐\n- 牛肉面\n' + '饮食明细。\n'.repeat(120));
  }
  const topicDate = moveDate(today, -60);
  fm.files.set('chat/' + topicDate + '.md', '## 用户\n\n本周要换班，晚餐时间待定。');
  fm.files.set('exercise/2026-12-02.md', '昨天跑步 30 分钟');
  fm.files.set('weekly/2026-11-29.md', 'AI 周报内容');
  fm.files.set('insights/2026-W48.md', '---\ntype: weekly_report\nstart_date: 2026-11-23\nend_date: 2026-11-29\n---\n复盘周报内容');
  const index = new IndexManager(fm);
  await index.rebuildIndex();
  const loader = new OnDemandLoader(index, fm);
  const smallTalk = await loader.loadForChat('今天天气真好', today);
  assert.equal(smallTalk.strategy, 'no_match');
  assert.equal(smallTalk.sources.length, 3);
  assert.ok(estimateTokens(smallTalk.text) <= 350);
  const diet = await loader.loadForChat('上周三吃了什么？', today);
  assert.equal(diet.sources[0].path, 'diet/2026-11-25.md');
  assert.match(diet.text, /牛肉面|继续查看/);
  assert.equal(diet.sources[0].excerpt, true);
  const exercise = await loader.loadForChat('昨天运动情况怎么样？', today);
  assert.match(exercise.text, /exercise\/2026-12-02\.md[\s\S]*跑步 30 分钟/);
  const report = await loader.loadForChat('看看上周周报', today);
  assert.match(report.text, /AI 周报内容/);
  assert.match(report.text, /复盘周报内容/);
  const topic = await loader.loadForChat('我上次说换班是什么时候？', today);
  assert.match(topic.text, /换班/);
  assert.equal(topic.sources[0].path, 'chat/' + topicDate + '.md');
  assert.ok(estimateTokens(diet.text) <= 350);
});

function toolCall(name, args, id) {
  return { id, function: { name, arguments: JSON.stringify(args) } };
}

test('只读结果可续页，饮食写回原文完整，较早的工具结果保留关联 ID', async () => {
  installWindowStub();
  const longText = '原始内容呀'.repeat(500);
  const fm = mockFm({ 'chat/2026-12-02.md': longText, 'diet/2026-12-02.md': longText });
  const svc = new LLMService(fm, {});
  const first = await svc.executeTool(toolCall('read_file', { path: 'chat/2026-12-02.md' }, 'c1'));
  const next = Number(first.content.match(/next_offset=(\d+)/)[1]);
  const page = await svc.executeTool(toolCall('read_file', { path: 'chat/2026-12-02.md', offset: next }, 'c2'));
  assert.ok(page.content.startsWith(longText.slice(next, next + 10)));
  assert.ok(estimateTokens(page.content) <= 1200);
  const full = await svc.executeTool(toolCall('read_file', { path: 'diet/2026-12-02.md' }, 'diet'));
  assert.equal(full.content, longText);
  const messages = await Promise.all(Array.from({ length: 5 }, (_, i) =>
    svc.executeTool(toolCall('read_file', { path: 'chat/2026-12-02.md' }, 'p' + i))));
  const trimmed = svc._toolBudgetMessages([full, ...messages]);
  assert.equal(trimmed[0].content, longText);
  assert.equal(trimmed[1].tool_call_id, 'p0');
  assert.match(trimmed[1].content, /已省略/);
  assert.equal(trimmed.at(-1).content, messages.at(-1).content);
});

test('实际流式请求共用召回和工具选择，确认偏好即时保存并可撤回', async () => {
  installWindowStub({}, { onDemandTokenBudget: 500 });
  const fm = mockFm({ 'diet/2026-12-02.md': '昨天的独特菜名：清炒苦瓜' });
  const received = [];
  const quote = '我一直喜欢清淡的口味';
  const llm = {
    async chatStream(messages, tools) {
      received.push({ messages, tools: tools.map(item => item.function.name) });
      if (messages.at(-1)?.content === quote) {
        return { tool_calls: [toolCall('remember_preference', { subject: '口味', value: '清淡', action: 'set', quote }, 'preference')] };
      }
      return { content: '好的', usage: { prompt_tokens: 50 } };
    },
  };
  const svc = new LLMService(fm, llm, new OnDemandLoader(new IndexManager(fm), fm));
  const currentDate = '2026-12-03';
  await svc.chatStream('昨天吃了什么？', [], { currentDate });
  assert.match(received[0].messages[0].content, /清炒苦瓜/);
  assert.ok(received[0].tools.includes('exercise_guide'));
  assert.ok(!received[0].tools.includes('pet_status'));
  assert.equal(svc.lastRequest.rounds[0].inputTokens, 50);
  assert.equal(svc.lastRequest.sources[0].path, 'diet/2026-12-02.md');

  await svc.chatStream('它现在怎么样？', [{ role: 'user', content: '聊聊我的宠物' }], { currentDate });
  assert.ok(received[1].tools.includes('pet_status'));
  assert.ok(!received[1].tools.includes('cultivation_status'));

  await svc.chatStream(quote, [], { currentDate, preferenceSource: { date: currentDate, messageIndex: 2, userText: quote } });
  assert.match(fm.files.get('rules/preferences.md'), /口味：清淡（来源 2026-12-03 #2）/);
  const clear = '不用记刚才的口味偏好了';
  await svc.executeTool(toolCall('remember_preference', { subject: '口味', action: 'clear', quote: clear }, 'clear'),
    { preferenceSource: { date: currentDate, messageIndex: 3, userText: clear } });
  assert.match(fm.files.get('rules/preferences.md'), /口味：已撤回（来源 2026-12-03 #3）/);
  assert.doesNotMatch(fm.files.get('rules/preferences.md'), /清淡/);
});
