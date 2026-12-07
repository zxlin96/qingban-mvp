import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CHAT_HISTORY_PATH, SettlementStore, settlementEvent } from '../js/settlement-store.js';

function memoryFiles(seed = {}) {
  const files = new Map(Object.entries(seed).map(([path, entry]) => [path, JSON.stringify(entry)]));
  return {
    failNextCommit: false,
    async readFile(path) { return files.get(path) ?? null; },
    async updateFiles(paths, update) {
      const writes = update(Object.fromEntries(paths.map(path => [path, files.get(path) ?? null])));
      if (this.failNextCommit) {
        this.failNextCommit = false;
        throw new Error('事务被中断');
      }
      for (const [path, content] of Object.entries(writes)) {
        if (content === null) files.delete(path);
        else files.set(path, content);
      }
      return writes;
    },
  };
}

test('跨天时原子保存旧对话、迁移旧结算，并建立漏掉的所有日期', async () => {
  const legacyPath = '.meta/rollover-pending.json';
  const old = { date: '2026-12-01', history: [{ role: 'user', content: '昨天走了半小时' }],
    queue: { steps: [{ id: 'habitReport', status: 'done' }] } };
  const current = { date: '2026-12-03', history: [{ role: 'user', content: '散步', _displayPhotos: ['photo'] }] };
  const fm = memoryFiles({ [legacyPath]: old, [CHAT_HISTORY_PATH]: current });
  const store = new SettlementStore(fm);
  fm.failNextCommit = true;
  await assert.rejects(store.prepare('2026-12-06'), /事务被中断/);
  assert.deepEqual(JSON.parse(await fm.readFile(CHAT_HISTORY_PATH)), current);
  assert.deepEqual(JSON.parse(await fm.readFile(legacyPath)), old);

  const { live, ledger } = await store.prepare('2026-12-06');
  assert.deepEqual(live, { date: '2026-12-06', history: [] });
  assert.deepEqual(Object.keys(ledger.days).sort(), ['01', '02', '03', '04', '05'].map(day => '2026-12-' + day));
  assert.equal(ledger.days['2026-12-01'].queue.steps[0].status, 'done');
  assert.deepEqual(ledger.days['2026-12-03'].history, [{ role: 'user', content: '散步', _hasPhoto: true }]);
  assert.equal(await fm.readFile(legacyPath), null);
  assert.deepEqual(await store.prepare('2026-12-06'), { live, ledger });
  assert.deepEqual(await store.prepare('2026-12-05'), { live, ledger });
});

test('更新单日进度保留新入队日期并清理超过七日的已结算记录', async () => {
  const store = new SettlementStore(memoryFiles());
  await store.prepare('2026-12-01');
  const initial = await store.prepare('2026-12-03');
  await store.prepare('2026-12-09');
  const row = initial.ledger.days['2026-12-01'];
  row.queue.steps = [{ id: 'habitReport', status: 'done' }, { id: 'habitRefresh', status: 'running' }];
  await store.saveDay(row);
  const second = await store.prepare('2026-12-09');
  assert.ok(second.ledger.days['2026-12-08']);
  assert.equal(second.ledger.days[row.date].queue.steps[0].status, 'done');
  row.completedAt = '2026-12-09T11:15:00+08:00';
  await store.saveDay(row);
  const { ledger } = await store.prepare('2026-12-09');
  assert.equal(ledger.days[row.date], undefined);
  assert.deepEqual(ledger.days['2026-12-02'].history, []);
});

test('诊断记录丢弃七天前的事件及未经允许的请求内容', async () => {
  const store = new SettlementStore(memoryFiles());
  const now = Date.now();
  await store.event({ at: now - 8 * 86400000, phase: 'run-start' });
  const event = { at: now, phase: 'headers', step: 'habitRefresh', date: '2026-12-07', source: 'android',
    elapsed: 500, http: 200, requestId: 'req-123', endpoint: 'https://local', apiKey: 'dummy', input: '对话', content: '模型回复' };
  await store.event(event);
  assert.deepEqual(await store.diagnostics(), [{ at: now, phase: 'headers', step: 'habitRefresh', date: '2026-12-07',
    source: 'android', elapsed: 500, http: 200, requestId: 'req-123' }]);
  assert.deepEqual(settlementEvent({ at: now, requestId: 'Bearer dummy', date: '2026-11-31' }), { at: now });
});
