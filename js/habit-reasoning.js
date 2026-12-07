const styles = ['auto', 'openai', 'anthropic', 'openrouter', 'budget'];
const efforts = ['default', 'low', 'medium', 'high'];
const budgets = { low: 2048, medium: 8192, high: 24576 };

export function habitReasoning({ baseURL, format, model, effort, style, maxTokens }) {
  const requested = efforts.includes(effort) ? effort : 'medium';
  style = styles.includes(style) ? style : 'auto';
  if (!baseURL || requested === 'default') return { params: {}, requested };

  let url;
  try { url = new URL(baseURL); } catch (_) { return { params: {}, requested }; }
  const host = url.hostname;
  const deepSeek = host === 'api.deepseek.com';
  const ark = /^ark\.[a-z0-9-]+\.volces\.com$/.test(host);
  const go = host === 'opencode.ai' && /^\/(?:zen|inference)\/go\//.test(url.pathname);
  const moonshot = /^api\.(?:moonshot\.(?:ai|cn)|kimi\.(?:ai|com))$/.test(host);
  const modelName = String(model || '').toLowerCase().split('/').at(-1);
  const deepSeekV4 = /^deepseek-(?:flash|v4(?:[.-]1)?-(?:flash|pro))(?:-[a-z0-9.-]+)?$/.test(modelName);
  const kimiK3 = moonshot && /^(?:kimi-)?k3(?:[.-]|$)/.test(modelName);
  const qwenBudget = /^(?:dashscope(?:-[a-z]+)?|[a-z0-9.-]+\.maas)\.aliyuncs\.com$/.test(host)
    && /^qwen(?:4-max|3\.8-(?:max|flash|2\.4t-a95b|27b|omni-flash)|3\.6-flash)(?:-|$)/.test(modelName);
  // 这些模型的中间档保留轻量推理。DeepSeek 接收 medium 时会按 high 运行。
  const mapsMediumToLow = deepSeek || kimiK3 || (deepSeekV4 && (ark || go || host === 'api-inference.modelscope.cn'));
  const sent = requested === 'medium' && mapsMediumToLow ? 'low' : requested;

  const enableThinking = style === 'auto' && (deepSeek || (ark && deepSeekV4));
  if (style === 'auto') {
    if (format === 'openai' && host === 'openrouter.ai') style = 'openrouter';
    else if (format === 'openai' && qwenBudget) style = 'budget';
    else style = format === 'anthropic' ? 'anthropic' : 'openai';
  }

  if (style === 'budget') {
    const budget = Math.min(budgets[requested], Math.floor(maxTokens / 2));
    if (!(budget >= 1024)) return { params: {}, requested };
    return format === 'anthropic'
      ? { params: { thinking: { type: 'enabled', budget_tokens: budget } }, requested, sent: budget, field: 'thinking.budget_tokens' }
      : { params: { enable_thinking: true, thinking_budget: budget }, requested, sent: budget, field: 'thinking_budget' };
  }
  if (style === 'anthropic') {
    return { params: { output_config: { effort: sent }, ...(enableThinking && { thinking: { type: 'adaptive' } }) },
      requested, sent, field: 'output_config.effort' };
  }
  if (style === 'openrouter') {
    return { params: { reasoning: { effort: sent } }, requested, sent, field: 'reasoning.effort' };
  }
  return { params: { reasoning_effort: sent, ...(enableThinking && { thinking: { type: 'enabled' } }) },
    requested, sent, field: 'reasoning_effort' };
}

export function isHabitReasoningRejected(error, params) {
  if (![400, 422].includes(error?.status)) return false;
  const parameter = String(error.parameter || '');
  if (Object.keys(params).some(field => parameter === field || parameter.startsWith(field + '.'))) return true;
  const message = String(error.message || '');
  return Object.keys(params).some(field => new RegExp(`\\b${field}\\b`, 'i').test(message))
    && /unsupported|not support|not (?:accepted|allowed|permitted|available|recognized|supported)|unknown|unrecognized|unexpected|invalid|extra[_ -](?:input|forbidden)|must be|only support|不支持|不允许|无效|未知参数/i.test(message);
}
