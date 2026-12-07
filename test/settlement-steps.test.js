import { test } from 'node:test';
import assert from 'node:assert/strict';
import { restoreSettlementSteps } from '../js/settlement-steps.js';

test('从旧结算恢复时按名称找回步骤 ID，并保留重复记录中的完成状态', () => {
  const steps = restoreSettlementSteps([
    { label: '保存昨日对话摘要', status: 'done', note: '已保存对话全文' },
    { label: '刷新习惯总结（近 21 天）', status: 'error', error: '模型连接中断' },
    { label: '快照记忆文件', status: 'done' },
    { label: '生成 AI 周报', status: 'running' },
    { label: '心境裁定（聊天→道心/心魔）', status: 'done' },
    { label: '快照记忆文件', status: 'error', error: '上一次失败' },
    { label: '生成 AI 周报', status: 'done' },
    { label: '重建记忆索引', status: 'running' },
  ]);

  assert.deepEqual(steps.map(step => [step.id, step.status]), [
    ['dailySummary', 'done'],
    ['habitRefresh', 'error'],
    ['cultMood', 'done'],
    ['memorySnapshot', 'done'],
    ['weeklyReport', 'done'],
    ['rebuildIndex', 'pending'],
  ]);
  assert.equal(steps[0].note, '已保存对话全文');
  assert.equal(steps[1].label, '刷新习惯总结（新增记录）');
  assert.equal(steps[3].error, undefined);
  assert.deepEqual(restoreSettlementSteps(steps), steps);
});

test('重开结算页时保留习惯补齐状态和待处理数', () => {
  const steps = restoreSettlementSteps([{ id: 'habitRefresh', status: 'deferred', note: '还有 17 天待处理' }]);
  assert.equal(steps[0].status, 'deferred');
  assert.equal(steps[0].note, '还有 17 天待处理');
});
