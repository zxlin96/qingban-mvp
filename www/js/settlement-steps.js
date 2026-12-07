// 步骤 ID 也用于结算设置。顺序仅用于展示，续跑不依赖列表位置。
export const SETTLEMENT_STEP_LABELS = {
  dailySummary: '保存昨日对话摘要',
  integrityCheck: '检查数据完整性',
  habitRefresh: '刷新习惯总结（新增记录）',
  habitReport: '保存昨日打卡记录',
  petTick: '宠物状态结算',
  petVoice: '宠物心声与性格',
  petSpecials: '宠物每日特供',
  cultTick: '修仙状态结算',
  cultLife: '本世生平续写',
  cultMood: '心境裁定（聊天→道心/心魔）',
  weeklyHabitSummary: '总结近一个月的习惯变化',
  memorySnapshot: '快照记忆文件',
  weeklyReport: '生成 AI 周报',
  rebuildIndex: '重建记忆索引',
  refreshReminders: '刷新每日定点提醒',
  autoDream: '生成长期洞察',
};

export const SETTLEMENT_STEP_IDS = Object.keys(SETTLEMENT_STEP_LABELS);
const stepIdsByLabel = new Map(Object.entries(SETTLEMENT_STEP_LABELS).map(([id, label]) => [label, id]));
stepIdsByLabel.set('刷新习惯总结（近 21 天）', 'habitRefresh');

export function restoreSettlementSteps(savedSteps) {
  if (!Array.isArray(savedSteps)) return [];
  const steps = new Map();
  for (const saved of savedSteps) {
    const id = saved?.id || stepIdsByLabel.get(saved?.label);
    if (!Object.hasOwn(SETTLEMENT_STEP_LABELS, id) || steps.get(id)?.status === 'done') continue;
    const status = ['done', 'error', 'deferred'].includes(saved.status) ? saved.status : 'pending';
    steps.set(id, {
      id,
      label: SETTLEMENT_STEP_LABELS[id],
      status,
      ...(Number.isInteger(saved.attempt) && { attempt: saved.attempt }),
      ...((status === 'error' || status === 'deferred') && saved.reason ? { reason: saved.reason } : {}),
      ...(status === 'error' && saved.error ? { error: saved.error } : {}),
      ...((status === 'done' || status === 'deferred') && saved.note ? { note: saved.note } : {}),
    });
  }
  return SETTLEMENT_STEP_IDS.filter(id => steps.has(id)).map(id => steps.get(id));
}
