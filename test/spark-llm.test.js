// spark-llm.test.js — SparkLLM 格式转换与 payload 组装测试
// 回归覆盖：v3.4.7（max_tokens 传参缺失）、v3.4.2（含图片时 max_tokens 被压到 4096 导致截断）
import { test, describe, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { installWindowStub, sseResponse, jsonResponse } from './helpers.mjs';

installWindowStub(
  { apiKey: 'test-key', baseURL: 'https://api.test/v1', model: 'k3', apiFormat: 'openai', maxOutputTokens: 32768 },
  {}
);
const { SparkLLM } = await import('../js/spark-llm.js');

const TEXT_MESSAGES = [
  { role: 'system', content: '你是轻伴' },
  { role: 'user', content: '我吃了两个包子' },
];
const IMG_MESSAGES = [
  { role: 'system', content: '你是轻伴' },
  { role: 'user', content: [
    { type: 'text', text: '这是什么菜' },
    { type: 'image_url', image_url: { url: 'data:image/jpeg;base64,QUJD' } },
  ] },
];

test('每日摘要通过 OpenAI 和 Anthropic 适配器读取结构化结果', async () => {
  const service = new SparkLLM();
  const summary = { summary: '用户提到换班', topics: ['换班'], preferences: [] };
  const input = [{ role: 'user', content: '准备换班\n[图片识别] 夜班表', userText: '准备换班', messageIndex: 0 }];
  const calls = [];
  service._request_openai = async payload => {
    calls.push(payload);
    return { choices: [{ message: { content: 'JSON 如下\n' + JSON.stringify(summary) } }] };
  };
  service._request_anthropic = async payload => {
    calls.push(payload);
    return { content: [{ type: 'text', text: JSON.stringify(summary) }] };
  };
  try {
    window.QINGBAN_CONFIG.apiFormat = 'openai';
    assert.deepEqual(await service.generateDailySummary(input, '2026-12-03'), summary);
    window.QINGBAN_CONFIG.apiFormat = 'anthropic';
    assert.deepEqual(await service.generateDailySummary(input, '2026-12-03'), summary);
  } finally {
    window.QINGBAN_CONFIG.apiFormat = 'openai';
  }
  for (const payload of calls) {
    const body = JSON.parse(payload.messages.at(-1).content);
    assert.equal(body.date, '2026-12-03');
    assert.deepEqual(body.messages, input);
  }
});

test('习惯刷新在两种协议都把取消信号传到请求，并限制输出', async () => {
  const fetchBefore = globalThis.fetch;
  const formatBefore = window.QINGBAN_CONFIG.apiFormat;
  try {
    for (const format of ['openai', 'anthropic']) {
      window.QINGBAN_CONFIG.apiFormat = format;
      const controller = new AbortController();
      let started;
      const request = new Promise(resolve => { started = resolve; });
      globalThis.fetch = (_url, init) => new Promise((resolve, reject) => {
        started(init);
        init.signal.addEventListener('abort', () => reject(init.signal.reason), { once: true });
      });
      const result = new SparkLLM().chat(TEXT_MESSAGES, null, {
        task: 'habit_refresh', signal: controller.signal, retries: 0, maxOutputTokens: 65535,
      });
      const init = await request;
      assert.equal(JSON.parse(init.body).max_tokens, 65535);
      controller.abort(new Error('结算超时'));
      await assert.rejects(result, /结算超时/);
      assert.equal(init.signal.aborted, true);
    }
  } finally {
    window.QINGBAN_CONFIG.apiFormat = formatBefore;
    globalThis.fetch = fetchBefore;
  }
});

test('非流式调用在直连和本地代理保留模型的截断原因', async () => {
  const fetchBefore = globalThis.fetch;
  const cfg = window.QINGBAN_CONFIG;
  try {
    for (const provider of ['openai', 'anthropic', 'proxy']) {
      window.QINGBAN_CONFIG = {
        ...cfg,
        apiFormat: provider === 'anthropic' ? 'anthropic' : 'openai',
        apiKey: provider === 'proxy' ? '' : cfg.apiKey,
      };
      globalThis.fetch = async () => jsonResponse(provider === 'anthropic'
        ? { stop_reason: 'max_tokens', content: [{ type: 'thinking', thinking: '…' }] }
        : { choices: [{ finish_reason: 'length', message: { content: null, reasoning_content: '…' } }] });
      const result = await new SparkLLM().chat(TEXT_MESSAGES, null, { task: 'habit_refresh', retries: 0 });
      assert.equal(result.stop_reason, provider === 'anthropic' ? 'max_tokens' : 'length');
      assert.equal(result.content, '');
    }
  } finally {
    window.QINGBAN_CONFIG = cfg;
    globalThis.fetch = fetchBefore;
  }
});

test('DeepSeek 官方习惯请求将中等映射为低档，其他兼容端点按选用协议发送中等', async () => {
  const previousFetch = globalThis.fetch;
  const previousConfig = window.QINGBAN_CONFIG;
  const requests = [];
  const ctx = { task: 'habit_refresh', retries: 0, requestTimeoutMs: 1000 };
  globalThis.fetch = async (url, options) => {
    requests.push({ url, payload: JSON.parse(options.body) });
    return jsonResponse({ choices: [{ message: { content: '{}' } }], content: [{ type: 'text', text: '{}' }] });
  };
  try {
    window.QINGBAN_CONFIG = { ...previousConfig, baseURL: 'https://api.deepseek.com', apiFormat: 'openai' };
    const service = new SparkLLM();
    await service.chat(TEXT_MESSAGES, null, ctx);
    await service.chat(TEXT_MESSAGES, null, { ...ctx, plainFormat: true });
    await service.chat(TEXT_MESSAGES, null, { retries: 0 });
    window.QINGBAN_CONFIG.baseURL = 'https://api.deepseek.com.example.test/v1';
    await service.chat(TEXT_MESSAGES, null, ctx);
    window.QINGBAN_CONFIG = { ...previousConfig, baseURL: 'https://api.deepseek.com/anthropic', apiFormat: 'anthropic' };
    await service.chat(TEXT_MESSAGES, null, ctx);
  } finally {
    window.QINGBAN_CONFIG = previousConfig;
    globalThis.fetch = previousFetch;
  }
  assert.deepEqual(requests[0].payload.thinking, { type: 'enabled' });
  assert.equal(requests[0].payload.reasoning_effort, 'low');
  assert.deepEqual(requests[0].payload.response_format, { type: 'json_object' });
  assert.equal(requests[1].payload.reasoning_effort, 'low');
  for (const { payload } of requests.slice(1)) assert.equal(payload.response_format, undefined);
  assert.equal(requests[2].payload.reasoning_effort, undefined);
  assert.equal(requests[3].payload.reasoning_effort, 'medium');
  assert.equal(requests[3].payload.thinking, undefined);
  assert.deepEqual(requests[4].payload.thinking, { type: 'adaptive' });
  assert.deepEqual(requests[4].payload.output_config, { effort: 'low' });
});

test('习惯刷新的流式请求使用各供应商的字段和档位', async (t) => {
  const previousConfig = window.QINGBAN_CONFIG;
  const previousSettings = window.QINGBAN_SETTINGS;
  let sent;
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    sent = JSON.parse(options.body);
    return Response.json({ choices: [{ message: { content: '{}' } }], content: [{ type: 'text', text: '{}' }] });
  });
  const cases = [
    ['https://ark.cn-beijing.volces.com/api/coding/v3', 'openai', 'deepseek-v4.1-flash', 'reasoning_effort', 'low'],
    ['https://ark.cn-beijing.volces.com/api/coding', 'anthropic', 'deepseek-v4.1-flash', 'output_config.effort', 'low'],
    ['https://ark.cn-beijing.volces.com/api/v3', 'openai', 'deepseek-v4-1-flash-261017', 'reasoning_effort', 'low'],
    ['https://ark.cn-beijing.volces.com/api/coding/v3', 'openai', 'other-model', 'reasoning_effort', 'medium'],
    ['https://opencode.ai/zen/go/v1', 'openai', 'deepseek-flash', 'reasoning_effort', 'low'],
    ['https://opencode.ai/inference/go/openai/v1', 'openai', 'deepseek-v4.1-flash', 'reasoning_effort', 'low'],
    ['https://api-inference.modelscope.cn/v1', 'openai', 'deepseek-ai/DeepSeek-V4.1-Flash-1017', 'reasoning_effort', 'low'],
    ['https://api.moonshot.cn/v1', 'openai', 'kimi-k3.1-pro', 'reasoning_effort', 'low'],
    ['https://api.kimi.com/coding', 'anthropic', 'k3', 'output_config.effort', 'low'],
    ['https://api.anthropic.com', 'anthropic', 'claude-sonnet-5', 'output_config.effort', 'medium'],
    ['https://openrouter.ai/api/v1', 'openai', 'openai/gpt-5.5', 'reasoning.effort', 'medium'],
    ['https://api.openai.com/v1', 'openai', 'gpt-5.5', 'reasoning_effort', 'medium'],
    ['https://dashscope.aliyuncs.com/compatible-mode/v1', 'openai', 'qwen4-max', 'thinking_budget', 8192],
  ];
  try {
    const service = new SparkLLM();
    for (const [baseURL, apiFormat, chatModel, field, effort] of cases) {
      window.QINGBAN_CONFIG = { ...previousConfig, baseURL, apiFormat };
      window.QINGBAN_SETTINGS = { ...previousSettings, chatModel };
      let traced;
      await service.chat(TEXT_MESSAGES, null, { task: 'habit_refresh', maxOutputTokens: 65535, requestTimeoutMs: 1000,
        onTrace: event => { if (event.type === 'request') traced = event; },
      });
      const label = `${baseURL} ${chatModel}`;
      assert.equal(field.split('.').reduce((obj, key) => obj?.[key], sent), effort, label);
      assert.equal(sent.thinking?.type, effort === 'low' && baseURL.includes('.volces.com')
        ? (apiFormat === 'anthropic' ? 'adaptive' : 'enabled') : undefined, label);
      assert.equal(sent.max_tokens ?? sent.max_completion_tokens, 65535, label);
      assert.equal(sent.stream, true, label);
      assert.deepEqual(JSON.parse(traced.input), sent, label);
      assert.deepEqual(traced.reasoningConfig, { requested: 'medium', sent: effort, field }, label);
    }
  } finally {
    window.QINGBAN_CONFIG = previousConfig;
    window.QINGBAN_SETTINGS = previousSettings;
  }
});

test('推理参数被接口拒绝后用默认档补试，同一连接记住结果，限流等其他错误不补试', async (t) => {
  const saved = window.QINGBAN_SETTINGS;
  const calls = [];
  const traces = [];
  let error;
  const context = { task: 'habit_refresh', requestTimeoutMs: 1000,
    onTrace: event => { if (event.type === 'request') traces.push(event.reasoningConfig); },
  };
  t.mock.method(globalThis, 'fetch', async (_url, options) => {
    const payload = JSON.parse(options.body);
    calls.push(payload);
    if (error) return Response.json({ error: { message: error.message } }, { status: error.status });
    if (payload.reasoning?.effort) return Response.json({ error: { message: 'Unknown argument', param: 'reasoning.effort' } }, { status: 400 });
    return Response.json({ choices: [{ message: { content: '{}' } }] });
  });
  try {
    window.QINGBAN_SETTINGS = { ...saved, habitReasoningStyle: 'openrouter', habitReasoningEffort: 'high' };
    const service = new SparkLLM();
    await service.chat(TEXT_MESSAGES, null, context);
    await service.chat(TEXT_MESSAGES, null, context);
    assert.deepEqual(calls.map(payload => payload.reasoning), [{ effort: 'high' }, undefined, undefined]);
    assert.deepEqual(traces.at(-1), { requested: 'high', fallback: true });

    window.QINGBAN_SETTINGS.habitReasoningEffort = 'default';
    await service.chat(TEXT_MESSAGES, null, context);
    assert.deepEqual(traces.at(-1), { requested: 'default' });

    window.QINGBAN_SETTINGS.habitReasoningEffort = 'low';
    for (error of [{ status: 429, message: 'reasoning quota exceeded' }, { status: 400, message: 'max_tokens exceed limit' }]) {
      const count = calls.length;
      await assert.rejects(service.chat(TEXT_MESSAGES, null, context), e => e.status === error.status);
      assert.equal(calls.length, count + 1);
    }
  } finally {
    window.QINGBAN_SETTINGS = saved;
  }
});

test('Android 习惯刷新把超时交给原生请求并回传 HTTP 状态', async (t) => {
  t.mock.method(Date, 'now', () => 0);
  const previous = window.Capacitor;
  const calls = [];
  let response = { status: 200, data: { choices: [{ message: { content: '{"observations":[]}' } }] } };
  try {
    window.Capacitor = { getPlatform: () => 'android',
      Plugins: { CapacitorHttp: { request: async options => { calls.push(options); return response; } } },
    };
    const service = new SparkLLM();
    const context = { task: 'habit_refresh', retries: 0, requestTimeoutMs: 120000 };
    assert.equal((await service.chat(TEXT_MESSAGES, null, context)).content, '{"observations":[]}');
    assert.equal(calls[0].connectTimeout, 15000);
    assert.equal(calls[0].readTimeout, 120000);
    assert.deepEqual(calls[0].data.messages, TEXT_MESSAGES);
    response = { status: 429, data: '{"error":{"message":"限流"}}' };
    await assert.rejects(service.chat(TEXT_MESSAGES, null, context), error => error.status === 429 && /限流/.test(error.message));
    assert.equal(calls.length, 2);
  } finally {
    window.Capacitor = previous;
  }
});

describe('格式转换（OpenAI → Anthropic）', () => {
  test('_hasImages 检测数组 content 中的图片', () => {
    const svc = new SparkLLM();
    assert.equal(svc._hasImages(TEXT_MESSAGES), false);
    assert.equal(svc._hasImages(IMG_MESSAGES), true);
  });

  test('system 提取、tool 消息转换、图片 data URL 转 base64', () => {
    const svc = new SparkLLM();
    const { system, messages } = svc._convertToAnthropicMessages([
      { role: 'system', content: 'sys-a' },
      { role: 'system', content: 'sys-b' },
      { role: 'user', content: 'hello' },
      { role: 'assistant', content: '', tool_calls: [
        { id: 't1', type: 'function', function: { name: 'write_file', arguments: '{"path":"a.md"}' } },
      ] },
      { role: 'tool', tool_call_id: 't1', content: 'ok' },
      { role: 'user', content: [
        { type: 'text', text: '看图' },
        { type: 'image_url', image_url: { url: 'data:image/png;base64,XYZ=' } },
      ] },
    ]);
    assert.equal(system, 'sys-a\n\nsys-b');
    assert.equal(messages.length, 4);
    assert.deepEqual(messages[0], { role: 'user', content: 'hello' });
    // assistant tool_calls → tool_use，arguments 字符串解析为对象
    assert.equal(messages[1].role, 'assistant');
    assert.deepEqual(messages[1].content[0], { type: 'tool_use', id: 't1', name: 'write_file', input: { path: 'a.md' } });
    // tool → user tool_result
    assert.deepEqual(messages[2].content[0], { type: 'tool_result', tool_use_id: 't1', content: 'ok' });
    // image_url → base64 image source
    assert.deepEqual(messages[3].content[1], { type: 'image', source: { type: 'base64', media_type: 'image/png', data: 'XYZ=' } });
  });

  test('_convertToAnthropicTools 映射 name/description/input_schema', () => {
    const svc = new SparkLLM();
    const tools = svc._convertToAnthropicTools([
      { type: 'function', function: { name: 'read_file', description: '读文件', parameters: { type: 'object', properties: {} } } },
    ]);
    assert.deepEqual(tools, [{ name: 'read_file', description: '读文件', input_schema: { type: 'object', properties: {} } }]);
    assert.equal(svc._convertToAnthropicTools(undefined), undefined);
  });

  test('_convertFromAnthropicResponse 映射文本/工具/用量', () => {
    const svc = new SparkLLM();
    const out = svc._convertFromAnthropicResponse({
      content: [
        { type: 'text', text: '好的' },
        { type: 'tool_use', id: 'u1', name: 'checkin_habit', input: { habit_name: '喝水', amount: 0.5 } },
      ],
      usage: { input_tokens: 120, output_tokens: 30 },
    }, 'k3');
    assert.equal(out.content, '好的');
    assert.deepEqual(out.tool_calls, [{
      id: 'u1', type: 'function',
      function: { name: 'checkin_habit', arguments: '{"habit_name":"喝水","amount":0.5}' },
    }]);
    assert.deepEqual(out.usage, { prompt_tokens: 120, completion_tokens: 30, total_tokens: 150 });
  });
});

describe('payload 组装（回归：v3.4.7 max_tokens 不生效）', () => {
  beforeEach(() => {
    globalThis.__capturedFetch = undefined;
  });

  test('OpenAI 格式：payload 携带 max_tokens = 配置值', async () => {
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) };
      return jsonResponse({ choices: [{ message: { content: 'hi' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } });
    };
    try {
      await svc.chat(TEXT_MESSAGES, [], {});
    } finally {
      globalThis.fetch = origFetch;
    }
    assert.equal(captured.body.max_tokens, 32768);
    assert.equal(captured.body.model, 'k3');
    assert.equal(captured.url, 'https://api.test/v1/chat/completions');
  });

  test('Anthropic 格式：无图 max_tokens = 配置值（不写死 4096 上限）', async () => {
    window.QINGBAN_CONFIG.apiFormat = 'anthropic';
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) };
      return jsonResponse({ content: [{ type: 'text', text: 'hi' }], usage: { input_tokens: 1, output_tokens: 1 } });
    };
    try {
      const out = await svc.chat(TEXT_MESSAGES, [], {});
      assert.equal(captured.body.max_tokens, 32768);
      assert.equal(out.content, 'hi');
      assert.equal(out.usage.total_tokens, 2);
    } finally {
      globalThis.fetch = origFetch;
      window.QINGBAN_CONFIG.apiFormat = 'openai';
    }
  });

  test('Anthropic 格式：含图片时 max_tokens 同样 = 配置值（回归 v3.4.2 截断）', async () => {
    window.QINGBAN_CONFIG.apiFormat = 'anthropic';
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      captured = { body: JSON.parse(opts.body) };
      return jsonResponse({ content: [{ type: 'text', text: '红烧肉' }], usage: {} });
    };
    try {
      await svc.chat(IMG_MESSAGES, [], {});
      assert.equal(captured.body.max_tokens, 32768);
      // 图片被转为 Anthropic base64 格式；system 消息被提取到 system 字段
      assert.equal(captured.body.messages.length, 1);
      assert.equal(captured.body.messages[0].content[1].type, 'image');
      assert.equal(captured.body.system, '你是轻伴');
    } finally {
      globalThis.fetch = origFetch;
      window.QINGBAN_CONFIG.apiFormat = 'openai';
    }
  });

  test('settings.maxOutputTokens 优先于 QINGBAN_CONFIG.maxOutputTokens', async () => {
    window.QINGBAN_SETTINGS.maxOutputTokens = 16384;
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      captured = { body: JSON.parse(opts.body) };
      return jsonResponse({ choices: [{ message: { content: 'x' } }], usage: {} });
    };
    try {
      await svc.chat(TEXT_MESSAGES, [], {});
      assert.equal(captured.body.max_tokens, 16384);
    } finally {
      globalThis.fetch = origFetch;
      delete window.QINGBAN_SETTINGS.maxOutputTokens;
    }
  });
});

describe('流式解析 _streamOpenAI', () => {
  test('文本增量拼接、finish_reason 透传、usage 捕获', async () => {
    const svc = new SparkLLM();
    const chunks = [];
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => sseResponse([
      'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
      'data:{"choices":[{"delta":{"content":"好"}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"stop"}],"usage":{"prompt_tokens":7,"completion_tokens":3,"total_tokens":10}}\n\n',
      'data: [DONE]\n\n',
    ]);
    try {
      const out = await svc._streamOpenAI(TEXT_MESSAGES, [], 'k3', 0.7, {}, (c) => chunks.push(c), false);
      assert.equal(out.content, '你好');
      assert.equal(out.stop_reason, 'stop');
      assert.deepEqual(out.usage, { prompt_tokens: 7, completion_tokens: 3, total_tokens: 10 });
      assert.deepEqual(chunks, ['你', '好']);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('工具调用参数按 index 跨 chunk 累加（回归：v2.9.4 截断场景的解析基础）', async () => {
    const svc = new SparkLLM();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => sseResponse([
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"c1","function":{"name":"write_file","arguments":""}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"path\\":"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"diet/x.md\\"}"}}]}}]}\n\n',
      'data: {"choices":[{"delta":{},"finish_reason":"max_tokens"}]}\n\n',
    ]);
    try {
      const out = await svc._streamOpenAI(TEXT_MESSAGES, [], 'k3', 0.7, {}, null, false);
      assert.equal(out.stop_reason, 'max_tokens'); // llm-service 据此跳过工具执行
      assert.deepEqual(out.tool_calls[0].function, { name: 'write_file', arguments: '{"path":"diet/x.md"}' });
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('流式中断返回部分内容并标记 stop_reason=error（回归：v3.1.0 后台切换容错）', async () => {
    const svc = new SparkLLM();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(c) {
          c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"部分"}}]}\n\n'));
          c.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"内容"}}]}\n\n'));
          // 异步报错：同步 error 会丢弃已入队 chunk，模拟不出"收到部分内容后中断"
          setTimeout(() => c.error(new Error('network reset')), 5);
        },
      });
      return { ok: true, body: { getReader: () => stream.getReader() } };
    };
    try {
      const out = await svc._streamOpenAI(TEXT_MESSAGES, [], 'k3', 0.7, {}, null, false);
      assert.equal(out.stop_reason, 'error');
      assert.ok(out.content.startsWith('部分内容'));
      assert.ok(out.content.includes('网络中断'));
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

describe('recognizeImages 图片预识别（两阶段发送）', () => {
  test('Anthropic 格式：无系统提示词、极简 hint、图片转 base64、视觉模型、返回修剪文本', async () => {
    window.QINGBAN_CONFIG.apiFormat = 'anthropic';
    window.QINGBAN_SETTINGS.visionModel = 'vtest';
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      captured = { body: JSON.parse(opts.body) };
      return jsonResponse({ content: [{ type: 'text', text: '  红烧肉约500kcal  ' }], usage: {} });
    };
    try {
      const out = await svc.recognizeImages(['data:image/jpeg;base64,AAA']);
      assert.equal(out, '红烧肉约500kcal');
      assert.equal(captured.body.model, 'vtest');
      assert.equal(captured.body.max_tokens, 4096);
      assert.equal(captured.body.system, undefined, '预识别不携带系统提示词');
      assert.equal(captured.body.messages.length, 1);
      assert.ok(captured.body.messages[0].content[0].text.includes('识别'));
      assert.deepEqual(captured.body.messages[0].content[1], {
        type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: 'AAA' },
      });
    } finally {
      globalThis.fetch = origFetch;
      window.QINGBAN_CONFIG.apiFormat = 'openai';
      delete window.QINGBAN_SETTINGS.visionModel;
    }
  });

  test('OpenAI 直连格式：content 数组含 image_url 原样携带', async () => {
    const svc = new SparkLLM();
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (_url, opts) => {
      captured = { body: JSON.parse(opts.body) };
      return jsonResponse({ choices: [{ message: { content: ' 体重秤 78.2kg ' } }], usage: {} });
    };
    try {
      const out = await svc.recognizeImages(['data:image/png;base64,XYZ']);
      assert.equal(out, '体重秤 78.2kg');
      assert.equal(captured.body.model, 'k3');
      assert.equal(captured.body.messages[0].content[1].type, 'image_url');
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('开发模式走 /api/chat 代理', async () => {
    const savedKey = window.QINGBAN_CONFIG.apiKey;
    delete window.QINGBAN_CONFIG.apiKey;
    const svc = new SparkLLM();
    assert.equal(svc.apkMode, false);
    svc.endpoint = 'http://proxy.test/api/chat';
    let captured;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async (url, opts) => {
      captured = { url, body: JSON.parse(opts.body) };
      return jsonResponse({ choices: [{ message: { content: '识别结果' } }] });
    };
    try {
      const out = await svc.recognizeImages(['data:image/jpeg;base64,A']);
      assert.equal(out, '识别结果');
      assert.ok(captured.url.endsWith('/api/chat'));
      assert.equal(captured.body.max_tokens, 4096);
    } finally {
      globalThis.fetch = origFetch;
      window.QINGBAN_CONFIG.apiKey = savedKey;
    }
  });

  test('空图片列表直接返回空串（不发请求）', async () => {
    const svc = new SparkLLM();
    let called = 0;
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => { called++; return jsonResponse({}); };
    try {
      assert.equal(await svc.recognizeImages([]), '');
      assert.equal(await svc.recognizeImages([null, '']), '');
      assert.equal(called, 0);
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  test('请求失败抛错（调用方据此回退原图直发）', async () => {
    const svc = new SparkLLM();
    const origFetch = globalThis.fetch;
    globalThis.fetch = async () => ({ ok: false, status: 400, text: async () => 'bad request' });
    try {
      await assert.rejects(() => svc.recognizeImages(['data:image/jpeg;base64,A']), /400/);
    } finally {
      globalThis.fetch = origFetch;
    }
  });
});

// v3.20.3 — 图片识别辅助上下文：携带用户随图发送的文字
describe('SparkLLM.buildRecognitionContext', () => {
  test('用户附言放在最前', () => {
    const ctx = SparkLLM.buildRecognitionContext({
      userText: '帮我看这杯的配料表',
      foodTypesMd: '## 主食\n- 包子',
      historyLines: ['用户: 早上好', 'AI: 早']
    });
    assert.ok(ctx.startsWith('【用户附言（随图发送，识别时请结合）】\n帮我看这杯的配料表'), ctx);
    const iNote = ctx.indexOf('用户附言');
    const iFood = ctx.indexOf('食物种类清单');
    const iHist = ctx.indexOf('今日对话记录');
    assert.ok(iNote < iFood && iFood < iHist, '三段顺序应为 附言→清单→对话');
  });

  test('空段跳过、全空返回空串（零上下文识别）', () => {
    assert.equal(SparkLLM.buildRecognitionContext({}), '');
    assert.equal(SparkLLM.buildRecognitionContext({ userText: '  ' }), '');
    const only = SparkLLM.buildRecognitionContext({ userText: '', foodTypesMd: '## 主食\n- 米饭' });
    assert.ok(only.startsWith('【用户食物种类清单'));
    assert.ok(!only.includes('用户附言') && !only.includes('今日对话记录'));
  });

  test('随图文字为空白/无文字时不产生空附言段', () => {
    // 纯图片发送（无文字）——上下文不应出现空附言头
    const ctx = SparkLLM.buildRecognitionContext({ userText: '', historyLines: ['用户: 昨天吃了火锅'] });
    assert.equal(ctx, '【今日对话记录】\n用户: 昨天吃了火锅');
  });
});
