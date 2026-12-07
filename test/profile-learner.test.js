import { test } from 'node:test';
import assert from 'node:assert/strict';
import { installWindowStub, mockFm } from './helpers.mjs';
import { ProfileLearner } from '../js/profile-learner.js';
import { BackupManager } from '../js/backup-manager.js';
import { estimateTokens } from '../js/context-budget.js';
import { activeHabitContext, LEARNED_HABITS_PATH, readHabitArchive } from '../js/learned-habits.js';

installWindowStub();
const topic = '饭后散步';
const evidence = '我吃完午饭在楼下散步了';
const legacy = '# AI 学习到的用户习惯\n\n## 运动规律\n- 饭后散步\n\n## 生活作息\n- 工作日早起\n  旧档案也提到了早班。\n\n## 更新日志\n- 保留首次导入记录\n';
const run = (learner, date, options) => learner.refreshHabits(21, date, { incremental: true, ...options });

function learnerWith(files, answer = () => []) {
  const fm = mockFm(files);
  const calls = [];
  const llm = {
    async chat(messages, tools, context) {
      assert.equal(tools, null);
      assert.equal(context.retries, 0);
      const { records, candidates } = JSON.parse(messages[1].content);
      calls.push({ records, candidates, context, system: messages[0].content,
        tokens: messages.reduce((sum, msg) => sum + estimateTokens(msg.content), 0) });
      const response = await answer(records, candidates, context);
      return Array.isArray(response) ? { content: JSON.stringify({ observations: response }) } : response;
    },
  };
  return { fm, calls, learner: new ProfileLearner(fm, llm) };
}

test('首次忽略旧结算日期，先补最早三天，后续补积压并恢复两天降频', async () => {
  const { fm, learner, calls } = learnerWith({
    '.meta/habits-refresh.json': '{"lastRefreshDate":"2026-12-06"}',
    'chat/2026-11-15.md': '超过首次观察范围',
    'archive/chat/2026-12-01.md': evidence.repeat(80),
    'chat/2026-12-02.md': '正式摘要，' + evidence.repeat(80),
    'archive/chat/2026-12-02.md': '重复旧副本',
    'chat/2026-12-03.md': evidence.repeat(80),
    'chat/2026-12-04.md': evidence,
    'chat/2026-12-06.md': evidence,
    'chat/2026-12-09.md': '未来记录',
  });

  const first = await run(learner, '2026-12-06');
  assert.equal(first.deferred, true);
  assert.equal(first.remainingDays, 2);
  assert.deepEqual(calls.map(call => call.records.map(record => record.date)), [
    ['2026-12-01'], ['2026-12-02'], ['2026-12-03'],
  ]);
  assert.match(calls[1].records[0].text, /^正式摘要/);
  assert.ok(calls.every(call => call.tokens <= 2800));
  assert.equal(readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH)).processedThrough, '2026-12-03');
  assert.equal((await run(learner, '2026-12-07')).remainingDays, 0);
  assert.deepEqual(calls.slice(3).map(call => call.records[0].date), ['2026-12-04', '2026-12-06']);

  fm.files.set('chat/2026-12-08.md', evidence);
  assert.equal((await run(learner, '2026-12-08')).skipped, true);
  assert.equal((await run(learner, '2026-12-09')).daysAnalyzed, 2);
  assert.equal((await run(learner, '2026-12-11')).summary, '无新对话摘要');
  assert.equal(calls.length, 7);
});

test('超时日期持久化，前后日期照常保存，点继续只补失败日期', async () => {
  const first = '2026-12-04';
  const second = '2026-12-05';
  const third = '2026-12-06';
  let completeLate;
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy,
    ['chat/' + first + '.md']: evidence,
    ['chat/' + second + '.md']: evidence,
    ['chat/' + third + '.md']: evidence,
  }, records => {
    if (calls.length === 2) return new Promise(resolve => { completeLate = resolve; });
    return [{ section: '运动规律', topic, quote: evidence, date: records[0].date }];
  });

  const partial = await run(learner, third, { timeoutMs: 50 });
  assert.equal(partial.success, false);
  assert.equal(partial.daysAnalyzed, 2);
  assert.equal(partial.remainingDays, 1);
  assert.match(partial.summary, /已检查 2 天.*等待 2026-12-05 的模型回复/);
  assert.notEqual(calls[0].context.signal, calls[1].context.signal);
  assert.notEqual(calls[1].context.signal, calls[2].context.signal);
  assert.ok(calls[2].context.requestTimeoutMs > 0);
  assert.equal(calls[1].context.signal.aborted, true);
  const content = await fm.readFile(LEARNED_HABITS_PATH);
  const progress = readHabitArchive(content);
  assert.equal(progress.processedThrough, first);
  assert.equal(progress.habitScannedThrough, third);
  assert.equal(progress.habitRetry[second].attempts, 1);
  assert.equal(progress.backlog, true);
  assert.deepEqual(progress.entries[0].evidence.map(item => item.date), [first, third]);

  completeLate([{ section: '运动规律', topic, quote: evidence, date: second }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), content);
  assert.equal((await run(learner, third)).deferred, true);
  assert.equal(calls.length, 3);
  const resumed = new ProfileLearner(fm, learner.llm);
  assert.equal((await run(resumed, third, { forceRetry: true })).daysAnalyzed, 1);
  assert.deepEqual(calls.map(call => call.records[0].date), [first, second, third, second]);
  const finalState = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.deepEqual(finalState.entries[0].evidence.map(item => item.date), [first, second, third]);
  assert.equal(finalState.settledOn, third);
  assert.equal(finalState.processedThrough, third);
  assert.deepEqual(finalState.habitRetry, {});
});

test('单日自动请求优先带相关旧习惯，长档案仍在输入预算内', async () => {
  const date = '2026-12-06';
  const oldTopics = Array.from({ length: 45 }, (_, index) => '- ' + index + '号历史习惯').join('\n');
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: '# 习惯\n\n## 运动规律\n' + oldTopics + '\n- ' + topic,
    ['chat/' + date + '.md']: evidence.repeat(80),
  });
  assert.equal((await run(learner, date)).success, true);
  assert.equal(calls[0].candidates.length, 12);
  assert.equal(calls[0].candidates[0].topic, topic);
  assert.ok(calls[0].tokens <= 2800);
  const state = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.ok(state.entries.some(entry => entry.topic === '44号历史习惯'));
});

test('证据按不同日期去重，旧习惯可休眠并凭新证据恢复', async () => {
  const { fm, learner } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy,
    'chat/2026-11-04.md': evidence,
    'chat/2026-11-05.md': evidence,
  }, (records, candidates) => records.filter(record => record.text.includes(evidence)).flatMap(record => {
    const observation = { section: '运动规律', topic, id: candidates.find(item => item.topic === topic)?.id, date: record.date, quote: evidence };
    return [observation, observation];
  }));
  await run(learner, '2026-11-04');
  let content = await fm.readFile(LEARNED_HABITS_PATH);
  assert.doesNotMatch(activeHabitContext(content, '2026-11-04'), /饭后散步/);
  assert.match(content, /旧档案也提到了早班/);
  assert.match(content, /待核实/);

  await run(learner, '2026-11-06');
  content = await fm.readFile(LEARNED_HABITS_PATH);
  assert.match(activeHabitContext(content, '2026-11-06'), /饭后散步.*活跃/);
  assert.doesNotMatch(activeHabitContext(content, '2026-11-27'), /饭后散步/);
  assert.match(content, /2026-11-05 对话依据：我吃完午饭在楼下散步了/);
  assert.equal(readHabitArchive(content).entries[0].evidence.length, 2);

  fm.files.set('chat/2026-12-07.md', evidence);
  await run(learner, '2026-12-07');
  content = await fm.readFile(LEARNED_HABITS_PATH);
  assert.match(activeHabitContext(content, '2026-12-07'), /饭后散步.*活跃/);
  assert.equal(readHabitArchive(content).entries[0].evidence.length, 3);
});

test('手动复核覆盖近 21 天，只合并有原文依据的增量', async () => {
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy,
    'chat/2026-11-16.md': '界外',
    'chat/2026-11-17.md': evidence,
    'chat/2026-12-07.md': '## 用户\n' + evidence + '\n[图片识别] 一张图片\n\n## 轻伴\n你可以试试在早上跑步',
  }, records => records.map(record => ({ section: '运动规律', topic, quote: evidence, date: record.date })));
  const result = await learner.refreshHabits(21, '2026-12-07');
  assert.equal(result.changes, 2);
  assert.deepEqual(calls[0].records.map(record => record.date), ['2026-11-17', '2026-12-07']);
  assert.equal(calls[0].records[1].text, evidence);
  const state = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.equal(state.processedThrough, null);
  assert.ok(state.entries.some(entry => entry.topic.includes('工作日早起')));
});

test('无效证据和模型失败都保留档案及待处理日期，重试能读到同一批', async () => {
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy, 'chat/2026-12-06.md': evidence,
  }, (_records, _known, _context) => {
    if (calls.length === 1) return [{ section: '运动规律', topic, quote: '杜撰的内容', date: '2026-12-06' }];
    if (calls.length === 2) throw new Error('限流');
    return [];
  });
  assert.equal((await run(learner, '2026-12-06')).success, false);
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), legacy);
  assert.equal((await run(learner, '2026-12-06')).success, true);
  assert.deepEqual(calls.map(call => call.records[0].date), Array(3).fill('2026-12-06'));
  assert.equal(readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH)).processedThrough, '2026-12-06');
});

test('一条证据无法核实时仍保存另一个有原文依据的观察', async () => {
  const date = '2026-12-06';
  const { fm, learner, calls } = learnerWith({ ['chat/' + date + '.md']: evidence }, () => [
    { section: '运动规律', topic, date, quote: evidence },
    { section: '运动规律', topic: '夜间跑步', date, quote: '我今天晚上跑步了' },
  ]);
  const result = await run(learner, date);
  assert.equal(result.changes, 1);
  assert.equal(calls.length, 1);
  const state = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.deepEqual(state.entries.map(entry => entry.topic), [topic]);
});

test('服务限流会停止本轮，后面的日期不再白白发请求', async () => {
  const date = '2026-12-06';
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy,
    'chat/2026-12-04.md': evidence,
    'chat/2026-12-05.md': evidence,
    'chat/2026-12-06.md': evidence,
  }, () => { throw Object.assign(new Error('Rate limit'), { status: 429 }); });
  const result = await run(learner, date);
  assert.match(result.summary, /429/);
  assert.equal(result.remainingDays, 3);
  assert.equal(calls.length, 1);
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), legacy);
});

test('每个日期有自己的完整预算，慢但成功的前一天不会用完后一天预算', async () => {
  const { learner, calls } = learnerWith({
    'chat/2026-12-05.md': evidence, 'chat/2026-12-06.md': evidence,
  }, () => new Promise(resolve => setTimeout(() => resolve([]), 75)));
  const result = await run(learner, '2026-12-06', { timeoutMs: 125 });
  assert.equal(result.success, true);
  assert.equal(result.daysAnalyzed, 2);
  assert.ok(calls.every(call => call.context.requestTimeoutMs > 100));
});

test('习惯请求默认使用 65535 输出额度和更长的后台及手动等待时间', async () => {
  const date = '2026-12-06';
  const { learner, calls } = learnerWith({ ['chat/' + date + '.md']: evidence });
  const settings = window.QINGBAN_SETTINGS;
  try {
    window.QINGBAN_SETTINGS = { ...settings, requestTimeout: 120 };
    assert.equal((await run(learner, date)).success, true);
    assert.equal((await learner.refreshHabits(21, date)).success, true);
    window.QINGBAN_SETTINGS.requestTimeout = 300;
    assert.equal((await learner.refreshHabits(21, date)).success, true);
    window.QINGBAN_SETTINGS.requestTimeout = 900;
    assert.equal((await learner.refreshHabits(21, date)).success, true);
  } finally {
    window.QINGBAN_SETTINGS = settings;
  }
  assert.deepEqual(calls.map(call => call.context.maxOutputTokens), [65535, 65535, 65535, 65535]);
  for (const [index, expected] of [180000, 240000, 300000, 600000].entries()) {
    const actual = calls[index].context.requestTimeoutMs;
    assert.ok(actual <= expected && actual > expected - 1000, `expected ${expected}, received ${actual}`);
  }
});

test('接口明确拒绝较大输出额度时降档，并复用本轮可用的额度', async () => {
  const date = '2026-12-06';
  const { learner, calls } = learnerWith({
    'chat/2026-12-05.md': evidence, ['chat/' + date + '.md']: evidence,
  }, (_records, _candidates, context) => {
    if (context.maxOutputTokens > 32768) {
      throw Object.assign(new Error('max_tokens must be less than or equal to 32768'), { status: 400 });
    }
    return [];
  });
  const result = await run(learner, date);
  assert.equal(result.success, true);
  assert.equal(result.daysAnalyzed, 2);
  assert.deepEqual(calls.map(call => call.context.maxOutputTokens), [65535, 32768, 32768]);
  assert.equal(calls[0].context.signal, calls[1].context.signal);
});

test('实时进度报告当前日期、降档补试和实际已保存天数', async () => {
  const first = '2026-12-05';
  const second = '2026-12-06';
  const { learner } = learnerWith({
    ['chat/' + first + '.md']: evidence, ['chat/' + second + '.md']: evidence,
  }, (records, _candidates, context) => {
    if (context.maxOutputTokens === 65535) {
      throw Object.assign(new Error('max_tokens must be less than 65535'), { status: 400 });
    }
    return [{ section: '运动规律', topic, date: records[0].date, quote: evidence }];
  });
  const events = [];
  const result = await run(learner, second, { onProgress: event => events.push(event) });
  assert.equal(result.success, true);
  assert.deepEqual(events.map(event => event.phase), [
    'scan', 'read', 'waiting', 'waiting', 'verify', 'save', 'saved',
    'read', 'waiting', 'verify', 'save', 'saved',
  ]);
  const waiting = events.filter(event => event.phase === 'waiting');
  assert.deepEqual(waiting.map(event => [event.date, event.batchNumber, event.savedDays, event.remainingDays, event.maxOutputTokens]), [
    [first, 1, 0, 2, 65535],
    [first, 1, 0, 2, 32768],
    [second, 2, 1, 1, 32768],
  ]);
  assert.equal(waiting[1].retryReason, 'outputLimit');
  assert.ok(waiting.every(event => event.startedAt < event.deadline));
  assert.equal(events.at(-1).savedDays, 2);
  assert.equal(events.at(-1).remainingDays, 0);
});

test('普通参数错误不会触发输出额度降档', async () => {
  const date = '2026-12-06';
  const { learner, calls } = learnerWith({ ['chat/' + date + '.md']: evidence }, () => {
    throw Object.assign(new Error('model name is invalid'), { status: 400 });
  });
  const result = await run(learner, date);
  assert.equal(result.success, false);
  assert.match(result.summary, /model name is invalid/);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].context.maxOutputTokens, 65535);
});

test('手动和后台同时进入时共用一个正在执行的入口', async () => {
  let finish;
  const { learner, calls } = learnerWith({ 'chat/2026-12-06.md': evidence }, () =>
    new Promise(resolve => { finish = resolve; }));
  const running = run(learner, '2026-12-06');
  await new Promise(resolve => setImmediate(resolve));
  const concurrent = await learner.refreshHabits(21, '2026-12-06');
  assert.equal(concurrent.busy, true);
  assert.equal(calls.length, 1);
  finish([]);
  assert.equal((await running).success, true);
});

test('拒绝计划和未完成行为作证，期间修改摘要会中止提交', async () => {
  const path = 'chat/2026-12-06.md';
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy, [path]: '我计划饭后散步。后来没去散步。',
  }, records => {
    if (calls.length === 1) fm.files.set(path, '我计划饭后散步。后来没去散步。用户补了一条消息。');
    return [{ section: '运动规律', topic, quote: '饭后散步', date: records[0].date }];
  });
  const failed = await run(learner, '2026-12-06');
  assert.equal(failed.success, false);
  assert.match(failed.summary, /对话摘要已变更/);
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), legacy);
  const result = await run(learner, '2026-12-06');
  assert.equal(result.changes, 0);
  assert.equal(readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH)).processedThrough, '2026-12-06');
});

test('模型断流后只补试一次，成功才前移增量日期', async () => {
  const eof = new Error('unexpected end of stream on com.android.okhttp.Address@22a60cac');
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy, 'chat/2026-12-06.md': evidence,
  }, () => {
    if (calls.length !== 4) throw eof;
    return [];
  });

  const failed = await run(learner, '2026-12-06');
  assert.equal(failed.summary, '模型连接中断，本批记录待下次刷新');
  assert.equal(calls.length, 2);
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), legacy);

  const recovered = await run(learner, '2026-12-06');
  assert.equal(recovered.success, true);
  assert.equal(calls.length, 4);
  assert.equal(calls[2].context.signal, calls[3].context.signal);
  assert.equal(readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH)).processedThrough, '2026-12-06');
});

test('可从带思考、说明和代码围栏的回复读取同一份有效 JSON', async () => {
  const date = '2026-12-06';
  const quote = '午饭后完成了{散步}，我标记为"已走"';
  const body = JSON.stringify({ observations: [{ date, section: '运动规律', topic, quote }] });
  const wrapped = '<think>输出参考 {"observations":[]}。</think>\n提取格式 {"类型":"习惯"}。\n```JSON\n' + body + '\n```\n已完成。';
  const { fm, learner, calls } = learnerWith({ ['chat/' + date + '.md']: quote }, () => ({ content: wrapped }));

  assert.equal((await run(learner, date)).changes, 1);
  assert.equal(calls.length, 1);
  const archive = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.equal(archive.processedThrough, date);
  assert.equal(archive.entries[0].evidence[0].quote, quote);
});

test('空正文、截断或格式有误时，原批次可补试一次并接受明确的空结果', async () => {
  const date = '2026-12-06';
  for (const response of [
    { content: '<think>准备输出 {"observations":[]}' },
    { content: '{"observations":[]}', stop_reason: 'length' },
    { content: '从记录中没有发现明显的习惯。' },
  ]) {
    const { fm, learner, calls } = learnerWith({
      [LEARNED_HABITS_PATH]: legacy, ['chat/' + date + '.md']: evidence.repeat(80),
    }, () => (calls.length === 1 ? response : []));
    const result = await run(learner, date);
    assert.equal(result.success, true);
    assert.equal(result.changes, 0);
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[0].records, calls[1].records);
    assert.equal(calls[0].context.signal, calls[1].context.signal);
    assert.equal(calls[1].context.plainFormat, true);
    assert.match(calls[1].system, /上次输出未能读取/);
    assert.ok(calls[1].tokens <= 2800);
    assert.equal(readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH)).processedThrough, date);
  }
});

test('两次都截断或存在多份结果时保留档案和待处理日期', async () => {
  const date = '2026-12-06';
  for (const { response, message } of [
    { response: { content: '{"observations":[', stop_reason: 'max_tokens' }, message: /输出被截断/ },
    { response: { content: '{"observations":[]}\n{"observations":[]}' }, message: /多份习惯观察/ },
    { response: { content: '' }, message: /没有返回习惯观察正文/ },
    { response: { content: '无结论' }, message: /习惯观察格式有误/ },
  ]) {
    const { fm, learner, calls } = learnerWith({
      [LEARNED_HABITS_PATH]: legacy, ['chat/' + date + '.md']: evidence,
    }, () => response);
    const result = await run(learner, date);
    assert.equal(result.success, false);
    assert.match(result.summary, message);
    assert.equal(calls.length, 2);
    const state = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
    assert.deepEqual(state.entries, readHabitArchive(legacy).entries);
    assert.equal(state.processedThrough, null);
    assert.equal(state.habitRetry[date].attempts, 1);
  }
});

test('鉴权失败直接返回，超时后收到断流也不会发起重试', async () => {
  const files = { [LEARNED_HABITS_PATH]: legacy, 'chat/2026-12-06.md': evidence };
  const denied = learnerWith(files, () => { throw new Error('模型请求失败 (401): 无效凭据'); });
  assert.match((await run(denied.learner, '2026-12-06')).summary, /401/);
  assert.equal(denied.calls.length, 1);

  const slow = learnerWith(files, (_records, _candidates, { signal }) => new Promise((_, reject) => {
    signal.addEventListener('abort', () => reject(new Error('unexpected end of stream')), { once: true });
  }));
  assert.match((await run(slow.learner, '2026-12-06', { timeoutMs: 40 })).summary, /超时/);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(slow.calls.length, 1);
  const state = readHabitArchive(await slow.fm.readFile(LEARNED_HABITS_PATH));
  assert.equal(state.processedThrough, null);
  assert.deepEqual(state.entries, readHabitArchive(legacy).entries);
});

test('超时取消请求，忽略迟到结果并允许下次处理', async () => {
  let resolveSlow;
  const { fm, learner, calls } = learnerWith({
    [LEARNED_HABITS_PATH]: legacy, 'chat/2026-12-06.md': evidence,
  }, () => calls.length === 1 ? new Promise(resolve => { resolveSlow = resolve; }) : []);
  const timedOut = await run(learner, '2026-12-06', { timeoutMs: 25 });
  assert.equal(timedOut.success, false);
  assert.match(timedOut.summary, /超时/);
  assert.equal(calls[0].context.signal.aborted, true);
  const deferred = readHabitArchive(await fm.readFile(LEARNED_HABITS_PATH));
  assert.equal(deferred.processedThrough, null);
  assert.deepEqual(deferred.entries, readHabitArchive(legacy).entries);

  assert.equal((await run(learner, '2026-12-06', { forceRetry: true })).success, true);
  const current = await fm.readFile(LEARNED_HABITS_PATH);
  resolveSlow([{ section: '运动规律', topic, quote: evidence, date: '2026-12-06' }]);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(await fm.readFile(LEARNED_HABITS_PATH), current);
});

test('可导入旧备份并在新备份里一起带走旧条目和结算进度', async () => {
  const oldBackup = await new BackupManager(mockFm({ [LEARNED_HABITS_PATH]: legacy })).buildBackupJson();
  const { fm, learner } = learnerWith({});
  const manager = new BackupManager(fm);
  await manager.importBackup(oldBackup);
  fm.files.set('chat/2026-12-07.md', evidence);
  await run(learner, '2026-12-07');

  const restored = mockFm();
  await new BackupManager(restored).importBackup(await manager.buildBackupJson());
  const state = readHabitArchive(await restored.readFile(LEARNED_HABITS_PATH));
  assert.equal(state.processedThrough, '2026-12-07');
  assert.ok(state.entries.some(entry => entry.topic === topic && entry.legacy));
  assert.ok(state.legacyNotes.includes('- 保留首次导入记录'));
});
