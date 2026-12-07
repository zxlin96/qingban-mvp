import { moveDate } from './index-manager.js';
import { restoreSettlementSteps, SETTLEMENT_STEP_LABELS } from './settlement-steps.js';

export const CHAT_HISTORY_PATH = '.meta/chat-history.json';
const LEGACY_QUEUE = '.meta/rollover-pending.json';
const LEDGER = '.meta/settlement.json';
const DIAGNOSTICS = '.meta/settlement-diagnostics.json';
const WEEK = 7 * 86400000;
const EVENT_LIMIT = 600;

const parse = (value, fallback) => {
  try { return JSON.parse(value) ?? fallback; } catch (_) { return fallback; }
};
const emptyLedger = () => ({ through: null, days: {} });
const validDate = date => typeof date === 'string' && moveDate(date, 0) === date;
const snapshot = history => (Array.isArray(history) ? history : []).map(({ _displayPhotos, ...message }) => {
  if (Array.isArray(message.content)) {
    message._hasPhoto ||= message.content.some(part => part.type === 'image_url');
    message.content = message.content.filter(part => part.type === 'text').map(part => part.text).join('\n');
  }
  if (_displayPhotos?.length) message._hasPhoto = true;
  return message;
});

export function withSettlementLock(name, work, { wait = false, requireShared = false } = {}) {
  const locks = globalThis.navigator?.locks;
  if (!locks) return requireShared ? Promise.resolve(null) : work();
  return locks.request('qingban-' + name, wait ? {} : { ifAvailable: true }, lock => lock ? work() : null);
}

export class SettlementStore {
  constructor(fm) { this.fm = fm; }

  // The queue and live date advance together. A failed commit leaves both readable as before.
  async prepare(today) {
    if (!validDate(today)) throw new Error('日期无效');
    let outcome;
    await this.fm.updateFiles([LEDGER, LEGACY_QUEUE, CHAT_HISTORY_PATH], current => {
      const ledger = parse(current[LEDGER], emptyLedger());
      const legacy = parse(current[LEGACY_QUEUE], null);
      const saved = parse(current[CHAT_HISTORY_PATH], null);
      const writes = {};
      if (validDate(legacy?.date) && legacy.queue) {
        ledger.days[legacy.date] ??= { ...legacy, history: snapshot(legacy.history),
          queue: { steps: restoreSettlementSteps(legacy.queue.steps) } };
        writes[LEGACY_QUEUE] = null;
      }
      const savedDate = validDate(saved?.date) ? saved.date : null;
      const lastDue = moveDate(today, -1);
      const oldestKnown = [legacy?.date, savedDate].filter(day => validDate(day) && day < today).sort()[0];
      ledger.through ||= oldestKnown ? moveDate(oldestKnown, -1) : lastDue;
      const addDay = date => ledger.days[date] ??= { date, history: [], queue: { steps: [] } };
      for (let date = moveDate(ledger.through, 1); date && date <= lastDue; date = moveDate(date, 1)) addDay(date);
      if (ledger.through < lastDue) ledger.through = lastDue;
      if (savedDate && savedDate < today) {
        const day = addDay(savedDate);
        if (!day.completedAt && !day.history.length) day.history = snapshot(saved.history);
      }
      const live = savedDate && savedDate >= today
        ? { date: savedDate, history: Array.isArray(saved.history) ? saved.history : [] }
        : { date: today, history: [] };
      if (live.date !== savedDate) writes[CHAT_HISTORY_PATH] = JSON.stringify(live);
      const recent = moveDate(today, -7);
      for (const [date, day] of Object.entries(ledger.days)) {
        if (day.completedAt && date < recent) delete ledger.days[date];
      }
      const serialized = JSON.stringify(ledger);
      if (serialized !== current[LEDGER]) writes[LEDGER] = serialized;
      outcome = { live, ledger };
      return writes;
    });
    return outcome;
  }

  async load() { return parse(await this.fm.readFile(LEDGER), emptyLedger()); }

  async saveDay(day) {
    // Only this day is updated, so a foreground date change can add work during a running step.
    const saved = JSON.stringify(day);
    await this.fm.updateFiles([LEDGER], current => {
      const ledger = parse(current[LEDGER], emptyLedger());
      ledger.days[day.date] = JSON.parse(saved);
      return { [LEDGER]: JSON.stringify(ledger) };
    });
  }

  async event(event) {
    const entry = settlementEvent(event);
    await this.fm.updateFiles([DIAGNOSTICS], current => {
      const items = parse(current[DIAGNOSTICS], []);
      return { [DIAGNOSTICS]: JSON.stringify([...items.filter(item => item.at >= entry.at - WEEK), entry].slice(-EVENT_LIMIT)) };
    });
  }

  async diagnostics() {
    return parse(await this.fm.readFile(DIAGNOSTICS), []).filter(item => item.at >= Date.now() - WEEK);
  }
}

const sources = ['android', 'foreground', 'manual'];
const phases = ['registered', 'worker-start', 'worker-stop', 'run-start', 'run-end', 'step-start', 'step-end',
  'request', 'sent', 'headers', 'bytes', 'reasoning', 'content', 'response-end', 'timeout', 'request-error',
  'habit-scan', 'habit-read', 'habit-verify', 'habit-save', 'habit-saved', 'habit-deferred'];
const reasons = ['offline', 'model-config', 'budget', 'dependency', 'interrupted', 'network', 'timeout', 'http',
  'failed', 'rate-limit', 'invalid-response', 'waiting', 'partial', 'done', 'error', 'deferred'];

// Allowlisted metadata only. The same record feeds the panel and the clipboard.
export function settlementEvent(value) {
  const { at, date, recordDate, run, source, step, phase, reason, http, requestId, elapsed, attempt } = value;
  return {
    at: Number.isFinite(at) ? at : Date.now(),
    ...(validDate(date) && { date }),
    ...(validDate(recordDate) && { recordDate }),
    ...(Number.isFinite(run) && { run }),
    ...(sources.includes(source) && { source }),
    ...(Object.hasOwn(SETTLEMENT_STEP_LABELS, step) && { step }),
    ...(phases.includes(phase) && { phase }),
    ...(reasons.includes(reason) && { reason }),
    ...(Number.isInteger(http) && http >= 100 && http <= 599 && { http }),
    ...(typeof requestId === 'string' && /^[a-zA-Z0-9_.:-]{1,90}$/.test(requestId) && { requestId }),
    ...(Number.isFinite(elapsed) && elapsed >= 0 && { elapsed }),
    ...(Number.isInteger(attempt) && attempt >= 0 && { attempt }),
  };
}

export function settlementFailure(error) {
  if (error?.status === 429 || /限流|rate.limit/i.test(error?.message || '')) return 'rate-limit';
  if (error?.status >= 400) return 'http';
  if (/超时|timeout|timed out/i.test(error?.message || '')) return 'timeout';
  if (/网络|连接中断|Failed to fetch|network|end of stream/i.test(error?.message || '')) return 'network';
  if (/格式|无效|截断/i.test(error?.message || '')) return 'invalid-response';
  return 'failed';
}

export function settlementReasonText(reason) {
  return {
    offline: '等待联网', 'model-config': '等待配置模型', budget: '本轮后台时间用完，待续跑',
    dependency: '等待前置步骤', interrupted: '上次运行中断', network: '模型连接中断',
    timeout: '等待模型超时', http: '模型接口返回错误', failed: '执行失败', 'rate-limit': '模型接口限流',
    'invalid-response': '模型响应无效', waiting: '等待执行', partial: '部分完成，待补跑',
    'foreground-active': '应用在前台，由前台接手', 'unsupported-webview': '系统 WebView 版本不支持后台运行',
    storage: '后台无法打开本地数据',
    done: '已完成', error: '执行失败', deferred: '待补跑',
  }[reason] || '';
}
