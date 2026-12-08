import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BASIC_ADVICE, DailyAdvice } from '../js/daily-advice.js';
import { mockFm } from './helpers.mjs';

test('断网时先保存基础建议，联网可更新并跨重启保留同日 AI 建议', async () => {
  const fm = mockFm();
  const date = '2026-12-08';
  const store = new DailyAdvice(fm);
  const offline = await store.refresh(date, { reason: 'offline' });
  assert.equal(offline.text, BASIC_ADVICE);
  assert.equal(offline.reason, 'offline');
  const states = [];
  const result = await store.refresh(date, { generate: async () => '- 晚饭后顺手记录实际吃了什么。',
    onUpdate: state => states.push(state) });
  assert.deepEqual(states.map(state => [state.source, !!state.updating]), [['local', false], ['local', true], ['ai', false]]);
  assert.equal(result.source, 'ai');
  const reopened = new DailyAdvice(fm);
  assert.deepEqual(await reopened.refresh(date, { generate: () => assert.fail('同日建议应复用') }), result);
  assert.equal(await reopened.load('2026-12-09'), null);
});

test('模型失败时保留基础建议，并限制自动重试频率', async () => {
  const store = new DailyAdvice(mockFm());
  const date = '2026-12-08';
  const unavailable = await store.refresh(date, { generate: () => { throw new Error('超时'); } });
  assert.equal(unavailable.reason, 'timeout');
  assert.equal(unavailable.text, BASIC_ADVICE);
  assert.ok(unavailable.retryAt > Date.now());
  let calls = 0;
  const options = { generate: () => { calls++; return '- 饭后记下实际餐点。'; } };
  assert.deepEqual(await store.refresh(date, options), unavailable);
  assert.equal(calls, 0);
  assert.equal((await store.refresh(date, { ...options, force: true })).source, 'ai');
  assert.equal(calls, 1);
});

test('较早一天迟到的模型回复不覆盖新一天的建议', async () => {
  const store = new DailyAdvice(mockFm());
  let finish;
  const old = store.refresh('2026-12-07', { generate: () => new Promise(resolve => { finish = resolve; }) });
  await new Promise(resolve => setImmediate(resolve));
  const current = await store.refresh('2026-12-08', { reason: 'offline' });
  finish('- 上一天的建议。');
  await old;
  assert.deepEqual(await store.load(current.date), current);
});
