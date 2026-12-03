// chat-manager.test.js — ChatManager 单元测试（含历史 Bug 回归：UTC 时区、跨天日期推进）
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ChatManager } from '../js/chat-manager.js';
import { dailyMessages, snapshotSignature } from '../js/daily-memory.js';
import { mockFm } from './helpers.mjs';

function newCM(initialFiles = {}) {
  const fm = mockFm(initialFiles);
  return { fm, cm: new ChatManager(fm) };
}

describe('ChatManager._getToday 本地时区（回归：2026-07-08 UTC 差一天 Bug）', () => {
  test('返回本地时区的今天，格式 YYYY-MM-DD', () => {
    const { cm } = newCM();
    const d = new Date();
    const expected = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    assert.equal(cm._getToday(), expected);
    assert.match(cm._getToday(), /^\d{4}-\d{2}-\d{2}$/);
  });
});

describe('ChatManager.getEffectiveToday（回归：凌晨 0-4 点熬夜不跨天）', () => {
  test('凌晨 0-3 点视为前一天', () => {
    const { cm } = newCM();
    for (const h of [0, 1, 2, 3]) {
      const now = new Date(2026, 8, 18, h, 30); // 2026-09-18 凌晨
      assert.equal(cm.getEffectiveToday(now), '2026-09-17', `hour=${h}`);
    }
  });

  test('凌晨 4 点起算当天', () => {
    const { cm } = newCM();
    for (const h of [4, 8, 13, 23]) {
      const now = new Date(2026, 8, 18, h, 0);
      assert.equal(cm.getEffectiveToday(now), '2026-09-18', `hour=${h}`);
    }
  });

  test('月初凌晨回退到上个月最后一天', () => {
    const { cm } = newCM();
    const now = new Date(2026, 8, 1, 2, 0); // 2026-09-01 02:00 → 前一天 08-31
    assert.equal(cm.getEffectiveToday(now), '2026-08-31');
  });

  test('1月1日凌晨回退到上一年', () => {
    const { cm } = newCM();
    const now = new Date(2027, 0, 1, 1, 0); // 2027-01-01 01:00 → 2026-12-31
    assert.equal(cm.getEffectiveToday(now), '2026-12-31');
  });

  test('不传 now 时与 _getToday 在白天时段一致', () => {
    const { cm } = newCM();
    if (new Date().getHours() >= 4) {
      assert.equal(cm.getEffectiveToday(), cm._getToday());
    }
  });
});

describe('getHistory / 图片消息格式', () => {
  test('getHistory 剥离 _displayPhotos 等下划线字段', () => {
    const { cm } = newCM();
    cm.addUserMessage('今天吃了包子');
    cm.addUserPhotoMessage('看看这个', ['data:image/jpeg;base64,AAA']);
    cm.addAssistantMessage('这是红烧肉');
    const h = cm.getHistory();
    assert.deepEqual(h, [
      { role: 'user', content: '今天吃了包子' },
      { role: 'user', content: '看看这个' },
      { role: 'assistant', content: '这是红烧肉' },
    ]);
  });

  test('replaceLastPhotoMessage 将旧 image_url 格式转为纯文本 + _displayPhotos（回归：多模态切换）', () => {
    const { cm } = newCM();
    cm.history.push({
      role: 'user',
      content: [
        { type: 'text', text: '这是什么菜' },
        { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,IMGDATA' } },
      ],
    });
    const replaced = cm.replaceLastPhotoMessage('红烧肉，约500千卡');
    assert.equal(replaced, true);
    assert.equal(cm.history[0].content, '这是什么菜\n[图片已识别，AI分析: 红烧肉，约500千卡]');
    assert.deepEqual(cm.history[0]._displayPhotos, ['data:image/jpeg;base64,IMGDATA']);
    assert.equal(cm.replaceLastPhotoMessage('x'), false); // 无旧格式消息时不动
  });
});

describe('每日摘要 saveDailySummary', () => {
  test('空历史不写摘要', async () => {
    const { fm, cm } = newCM();
    await cm.saveDailySummary(undefined);
    assert.equal(fm.files.size, 0);
  });

  test('LLM 不可用时降级全文拼接，写入 chat/日期.md 并更新 INDEX.md', async () => {
    const { fm, cm } = newCM();
    cm.currentDate = '2026-09-18';
    cm.addUserMessage('午餐吃了牛肉面');
    cm.addAssistantMessage('牛肉面约450千卡，记得晚餐少吃点主食');
    await cm.saveDailySummary(undefined);

    const content = fm.files.get('chat/2026-09-18.md');
    assert.match(content, /^---\ndate: 2026-09-18\nsnapshot:/);
    assert.ok(content.includes('# 2026-09-18 对话摘要'));
    assert.ok(content.includes('## 用户\n午餐吃了牛肉面'));
    assert.ok(content.includes('## 轻伴\n牛肉面约450千卡'));
    const index = fm.files.get('INDEX.md');
    assert.ok(index.includes('- chat/2026-09-18.md — 午餐吃了牛肉面'));
  });

  test('LLM 可用时生成真摘要；占位符输出视为失败并降级', async () => {
    const { fm, cm } = newCM();
    cm.currentDate = '2026-09-18';
    cm.addUserMessage('体重80公斤');

    const goodLLM = { generateDailySummary: async () => ({ summary: '· 体重记录：80公斤', topics: ['体重'] }) };
    await cm.saveDailySummary(goodLLM);
    assert.match(fm.files.get('chat/2026-09-18.md'), /topics: 体重[\s\S]+· 体重记录：80公斤/);

    const badLLM = { generateDailySummary: async () => '【摘要生成失败】' };
    await cm.saveDailySummary(badLLM, cm.history, '2026-09-19');
    const content = fm.files.get('chat/2026-09-19.md');
    assert.ok(content.includes('## 用户\n体重80公斤'), '应降级为全文拼接');
  });

  test('超 500 字摘要在句子边界截断', async () => {
    const { cm } = newCM();
    const long = '这是一个要点。'.repeat(100); // 700 字，含句号边界
    const truncated = cm._truncateSummary(long, 500);
    assert.ok(truncated.length <= 502);
    assert.ok(truncated.endsWith('…'));
  });
});

describe('上下文压缩 compactHistory', () => {
  test('低于阈值不压缩', async () => {
    const { cm } = newCM();
    cm.addUserMessage('hi');
    const r = await cm.compactHistory(null);
    assert.deepEqual(r, { compacted: false, reason: 'below_threshold' });
  });

  test('超过阈值：保留最近 4 条，旧消息替换为系统摘要', async () => {
    const { cm } = newCM();
    for (let i = 0; i < 10; i++) {
      cm.addUserMessage(`消息${i}，内容足够长一些用来估算token`);
      cm.addAssistantMessage(`回复${i}`);
    }
    const r = await cm.compactHistory({ llm: {} }); // 无 generateSummary → 降级
    assert.equal(r.compacted, true);
    assert.equal(cm.history.length, 1 + cm.keepRecentRounds);
    assert.equal(cm.history[0].role, 'system');
    assert.ok(cm.history[0].content.includes('[之前的对话已压缩]'));
    assert.ok(cm.history[0].content.includes('消息0')); // 降级摘要截取前 60 字
  });
});

describe('跨天推进 advanceDay', () => {
  test('日期 +1、清空历史、写摘要', async () => {
    const { fm, cm } = newCM();
    cm.currentDate = '2026-09-17';
    cm.addUserMessage('早餐吃了鸡蛋');
    cm.addAssistantMessage('好的，已记录');
    const next = await cm.advanceDay(null, null);
    assert.equal(next, '2026-09-18');
    assert.equal(cm.currentDate, '2026-09-18');
    assert.equal(cm.history.length, 0);
    assert.ok(fm.files.get('chat/2026-09-17.md'));
    assert.equal(fm.files.get('.meta/chat-history.json'), '');
  });

  test('跨月正确推进（9-30 → 10-01）', async () => {
    const { cm } = newCM();
    cm.currentDate = '2026-09-30';
    const next = await cm.advanceDay(null, null);
    assert.equal(next, '2026-10-01');
  });

  test('传入 profileLearner 时刷新习惯档案，失败不中断跨天', async () => {
    const { cm } = newCM();
    cm.currentDate = '2026-09-17';
    let called = 0;
    const okLearner = { refreshHabits: async (days) => { called++; return { learned: true, summary: `${days}天` }; } };
    await cm.advanceDay(okLearner, null);
    assert.equal(called, 1);
    assert.deepEqual(cm._lastLearnResult, { learned: true, summary: '21天' });

    const badLearner = { refreshHabits: async () => { throw new Error('超时'); } };
    await cm.advanceDay(badLearner, null);
    assert.equal(cm.currentDate, '2026-09-19'); // 失败仍推进
    assert.ok(cm._lastLearnResult.summary.includes('超时'));
  });
});

describe('token 用量记录', () => {
  test('按日重置并累计', async () => {
    const { fm, cm } = newCM();
    cm.tokenUsage.today.date = '2026-01-01';
    await cm.recordTokenUsage({ prompt_tokens: 100, completion_tokens: 50 });
    assert.equal(cm.tokenUsage.today.input, 100);
    assert.equal(cm.tokenUsage.today.calls, 1);
    assert.equal(cm.tokenUsage.total.input, 100);
    await cm.recordTokenUsage({ prompt_tokens: 10, completion_tokens: 0 });
    assert.equal(cm.tokenUsage.today.input, 110);
    assert.equal(cm.getTokenUsageInfo().todayCalls, 2);
    assert.ok(fm.files.get('.meta/token-usage.json'));
  });
});

describe('图片消息预识别文字（两阶段发送 v3.6.1）', () => {
  test('getHistory 将 _recognition 以 [图片识别] 并入上下文，_displayPhotos 不外泄', () => {
    const { cm } = newCM();
    cm.addUserPhotoMessage('看看这个', ['data:image/jpeg;base64,A'], '红烧肉，约500kcal');
    cm.addAssistantMessage('已记录午餐');
    assert.deepEqual(cm.getHistory(), [
      { role: 'user', content: '看看这个\n[图片识别] 红烧肉，约500kcal' },
      { role: 'assistant', content: '已记录午餐' },
    ]);
  });

  test('无用户文字时识别文字独立成消息内容', () => {
    const { cm } = newCM();
    cm.addUserPhotoMessage('', ['data:image/jpeg;base64,A'], '体重秤 78.2kg');
    assert.equal(cm.getHistory()[0].content, '[图片识别] 体重秤 78.2kg');
  });

  test('无识别文字的图片消息保持纯文本；旧格式数组消息原样通过', () => {
    const { cm } = newCM();
    cm.addUserPhotoMessage('hi', ['x']);
    assert.equal(cm.getHistory()[0].content, 'hi');
    cm.history.push({ role: 'user', content: [{ type: 'text', text: '旧格式' }] });
    assert.deepEqual(cm.getHistory()[1].content, [{ type: 'text', text: '旧格式' }]);
  });

  test('getHistoryForRequest 弹出末尾用户消息（当前消息由 userMessage 携带，修复双发）', () => {
    const { cm } = newCM();
    cm.addUserMessage('a');
    cm.addAssistantMessage('b');
    cm.addUserPhotoMessage('看看', ['img'], '红烧肉');
    const h = cm.getHistoryForRequest();
    assert.deepEqual(h.map((m) => m.content), ['a', 'b']);
    // 原 history 不受影响
    assert.equal(cm.history.length, 3);
  });

  test('saveHistory/loadHistory 往返保留 _recognition 与 _displayPhotos', async () => {
    const { fm, cm } = newCM();
    cm.addUserPhotoMessage('看看这个', ['data:image/jpeg;base64,A'], '红烧肉');
    const cm2 = new ChatManager(fm);
    const saved = await cm2.loadHistory();
    assert.equal(saved.history[0]._recognition, '红烧肉');
    assert.deepEqual(saved.history[0]._displayPhotos, ['data:image/jpeg;base64,A']);
  });
});

describe('saveDailySummary 快照参数（跨天后台结算 v3.10.0）', () => {
  test('显式传入昨日快照与日期：从快照生成摘要，不读 live 状态', async () => {
    const { fm, cm } = newCM();
    cm.currentDate = '2026-09-26'; // live 已切今天
    cm.addUserMessage('今天的新消息');
    const snapshot = [
      { role: 'user', content: '昨天吃了火锅' },
      { role: 'assistant', content: '已记录，约1200千卡' },
    ];
    await cm.saveDailySummary(undefined, snapshot, '2026-09-25');

    const content = fm.files.get('chat/2026-09-25.md');
    assert.ok(content.includes('昨天吃了火锅'));
    assert.ok(!content.includes('今天的新消息'), '不得混入今天的内容');
    assert.ok(fm.files.get('INDEX.md').includes('- chat/2026-09-25.md — 昨天吃了火锅'));
    assert.ok(!fm.files.has('chat/2026-09-26.md'), 'live 状态不产生文件');
  });

  test('快照为空时不写任何文件（跨天当日没聊天的场景）', async () => {
    const { fm, cm } = newCM();
    const before = fm.files.size;
    await cm.saveDailySummary(undefined, [], '2026-09-25');
    assert.equal(fm.files.size, before);
  });
});

describe('晚间草稿预生成决策（v3.12.0）', () => {
  const evening = new Date(2026, 8, 26, 22, 30);

  test('非晚间 / 无对话 → 不生成', () => {
    assert.equal(ChatManager.pregenerateDraftDecision({ historyLen: 5, now: new Date(2026, 8, 26, 20, 0) }).reason, 'not_evening');
    assert.equal(ChatManager.pregenerateDraftDecision({ historyLen: 0, now: evening }).reason, 'no_conversation');
  });

  test('晚间无草稿 / 有新消息 → 生成', () => {
    assert.deepEqual(ChatManager.pregenerateDraftDecision({ historyLen: 5, now: evening }), { run: true, reason: 'ok' });
    const marker = { date: '2026-09-26', historyLen: 3, lastAttempt: new Date(2026, 8, 26, 22, 0).toISOString() };
    assert.equal(ChatManager.pregenerateDraftDecision({ marker, historyLen: 5, now: evening }).run, true);
  });

  test('草稿已覆盖全部消息 → 不生成；20 分钟内节流 → 不生成', () => {
    const marker = { date: '2026-09-26', historyLen: 5, lastAttempt: new Date(2026, 8, 26, 22, 0).toISOString() };
    assert.equal(ChatManager.pregenerateDraftDecision({ marker, historyLen: 5, now: evening }).reason, 'no_new_messages');
    const marker2 = { date: '2026-09-26', historyLen: 3, lastAttempt: new Date(2026, 8, 26, 22, 0).toISOString() };
    assert.equal(ChatManager.pregenerateDraftDecision({ marker: marker2, historyLen: 5, now: new Date(2026, 8, 26, 22, 10) }).reason, 'throttled');
  });
});

describe('每日整理提交与重试', () => {
  test('晚间草稿仅对相同的文字和识别结果复用，日结重复提交不重复写索引', async () => {
    const { fm, cm } = newCM();
    const date = '2026-09-26';
    let calls = 0;
    const llm = { generateDailySummary: async messages => {
      calls++;
      assert.match(messages[0].content, /\[图片识别\] 沙拉/);
      return { summary: '晚餐沙拉', topics: ['沙拉'] };
    }};
    const history = [{ role: 'user', content: '晚餐', _recognition: '沙拉', _displayPhotos: ['example'] }];
    const messages = dailyMessages(history);
    const result = await cm.prepareDailySummary(llm, messages, date);
    assert.equal(fm.files.size, 0);
    const draft = { date, signature: await snapshotSignature(messages), result };
    await cm.saveDailySummary(llm, history, date, { draft });
    assert.equal((await cm.saveDailySummary(llm, history, date, { draft })).mode, 'reused');
    assert.equal(calls, 1);
    assert.equal(fm.files.get('INDEX.md').match(/chat\/2026-09-26\.md/g).length, 1);

    const stale = { ...draft, date: '2026-09-27' };
    await cm.saveDailySummary(llm, [{ ...history[0], _recognition: '沙拉和米饭' }], stale.date, { draft: stale });
    assert.equal(calls, 2);
  });

  test('超时提交全文，稍后返回的候选偏好不写入', async () => {
    const { fm, cm } = newCM();
    const history = [{ role: 'user', content: '以后优先无糖饮品' }];
    let finish;
    const llm = { generateDailySummary: () => new Promise(resolve => { finish = resolve; }) };
    const result = await cm.saveDailySummary(llm, history, '2026-09-25', { timeoutMs: 5 });
    assert.equal(result.mode, 'fallback');
    finish({ summary: '晚到的日报', topics: ['无糖'], preferences: [
      { subject: '饮品甜度', action: 'set', value: '无糖', quote: history[0].content, messageIndex: 0 },
    ] });
    await new Promise(resolve => setImmediate(resolve));
    assert.match(fm.files.get('chat/2026-09-25.md'), /## 用户\n以后优先无糖饮品/);
    assert.equal(fm.files.has('rules/preferences.md'), false);
  });

  test('排除一次性行为、助手和推测，旧结算保留新更正与旧档', async () => {
    const { fm, cm } = newCM({
      'chat/2026-09-24.md': '历史记录原文',
      'chat/2026-09-25.md': '升级前的晚间稿全文',
      'rules/preferences.md': '# 饮食偏好\n\n旧档正文\n\n## 用户确认的长期偏好\n- 饮品甜度：微糖（来源 2026-09-26 #0）\n',
    });
    const history = [
      { role: 'user', content: '以后优先无糖饮品' },
      { role: 'user', content: '今天喝了奶茶' },
      { role: 'assistant', content: '你或许喜欢柠檬' },
      { role: 'user', content: '我喜欢香草味' },
      { role: 'user', content: '也许我更喜欢抹茶' },
    ];
    const llm = { generateDailySummary: async () => ({
      summary: '讨论了饮品口味',
      topics: ['饮品甜度'],
      preferences: ['饮品甜度', '奶茶', '柠檬', '香草', '抹茶'].map((subject, messageIndex) => ({
        subject, action: 'set', value: messageIndex === 0 ? '无糖' : subject, messageIndex, quote: history[messageIndex].content,
      })),
    }) };
    await cm.saveDailySummary(llm, history, '2026-09-25');
    const prefs = fm.files.get('rules/preferences.md');
    assert.match(prefs, /饮品甜度：微糖/);
    assert.match(prefs, /香草：香草（来源 2026-09-25 #3）/);
    assert.match(prefs, /旧档正文/);
    assert.doesNotMatch(prefs, /无糖|奶茶|柠檬|抹茶/);
    assert.equal(fm.files.get('chat/2026-09-24.md'), '历史记录原文');
    assert.equal(fm.files.get('archive/chat/2026-09-25-upgrade.md'), '升级前的晚间稿全文');
  });
});
