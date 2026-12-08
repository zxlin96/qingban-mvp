import { settlementFailure, withSettlementLock } from './settlement-store.js';

const PATH = '.meta/daily-advice.json';
const RETRY_MS = 30 * 60 * 1000;
export const BASIC_ADVICE = '- 先选一项今天做得到的习惯，完成后打个卡。\n- 吃完第一餐，顺手记下吃了什么。';

function readAdvice(raw) {
  try { return JSON.parse(raw); } catch (_) { return null; }
}

export class DailyAdvice {
  constructor(fm) { this.fm = fm; }

  async load(date) {
    const saved = readAdvice(await this.fm.readFile(PATH));
    return saved?.date === date ? saved : null;
  }

  async _save(advice) {
    let result = advice;
    await this.fm.updateFiles([PATH], current => {
      const old = readAdvice(current[PATH]);
      if (old?.date > advice.date) return {};
      if (old?.date === advice.date && old.source === 'ai') {
        result = old;
        return {};
      }
      return { [PATH]: JSON.stringify(advice) };
    });
    return result;
  }

  async refresh(date, { generate, reason = 'offline', force = false, onUpdate = () => {} } = {}) {
    const basic = { date, text: BASIC_ADVICE, source: 'local', reason };
    return await withSettlementLock('daily-advice', async () => {
      const saved = await this.load(date);
      let advice = saved || await this._save(basic);
      if (!generate && advice.source === 'local') advice = { ...advice, reason };
      onUpdate(advice);
      if (!generate || advice.source === 'ai' || (!force && advice.retryAt > Date.now())) return advice;

      onUpdate({ ...advice, updating: true });
      try {
        const text = (await generate())?.trim();
        if (!text || /^【(?:错误|生成失败)/.test(text)) throw new Error('建议格式无效');
        advice = await this._save({ date, text, source: 'ai', updatedAt: new Date().toISOString() });
      } catch (error) {
        advice = await this._save({ ...basic, reason: settlementFailure(error), retryAt: Date.now() + RETRY_MS });
      }
      onUpdate(advice);
      return advice;
    }) || await this.load(date) || basic;
  }
}
