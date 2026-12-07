import { test } from 'node:test';
import assert from 'node:assert/strict';
import { requestHabitHttp } from '../js/habit-http.js';

const encoder = new TextEncoder();
const tick = () => new Promise(resolve => setImmediate(resolve));
const options = {
  urls: { json: 'https://example.invalid/v1/chat/completions?key=private', stream: 'https://example.invalid/v1/chat/completions?key=private' },
  headers: { Authorization: 'Bearer private' },
  payload: { messages: [{ role: 'user', content: '测试' }], max_tokens: 65535 },
  format: 'openai', model: 'test-model', timeoutMs: 1000,
};

test('流式详情分开报告响应头、保活字节、推理与正文，结束标记可停止读取', async (t) => {
  let stream;
  let cancelled = false;
  const trace = [];
  t.mock.method(globalThis, 'fetch', async () => new Response(new ReadableStream({
    start(controller) { stream = controller; },
    cancel() { cancelled = true; },
  }), { headers: { 'Content-Type': 'text/event-stream', 'X-Request-ID': 'test-id' } }));
  const result = requestHabitHttp({ ...options, onTrace: event => trace.push(event) });
  await tick();
  assert.deepEqual(trace.map(event => event.type), ['request', 'headers']);
  assert.equal(trace[0].endpoint, 'https://example.invalid/v1/chat/completions');
  assert.equal(JSON.parse(trace[0].input).max_tokens, 65535);
  assert.equal(JSON.stringify(trace).includes('private'), false);
  assert.equal(trace[1].requestId, 'test-id');

  stream.enqueue(encoder.encode(': keep-alive\r\n\r\n'));
  await tick();
  assert.deepEqual(trace.map(event => event.type), ['request', 'headers', 'bytes']);
  stream.enqueue(encoder.encode('data: {"choices":[{"delta":{"reasoning_content":"推理"}}]}\n\n'));
  await tick();
  assert.equal(trace.at(-1).channel, 'reasoning');
  stream.enqueue(encoder.encode('data: {"choices":[{"delta":{"content":"第一段"'));
  stream.enqueue(encoder.encode('}}]}\n\ndata: {"choices":[{"delta":{"content":"第二段"},"finish_reason":"stop"}],"usage":{"completion_tokens":12}}\n\ndata: [DONE]\n\n'));
  assert.equal((await result).content, '第一段第二段');
  assert.deepEqual(trace.filter(event => event.channel === 'content').map(event => event.text), ['第一段', '第二段']);
  assert.equal(trace.at(-1).usage.output, 12);
  assert.equal(cancelled, true);
});

test('Anthropic 流式输出跟踪推理、正文和结束原因', async (t) => {
  const trace = [];
  t.mock.method(globalThis, 'fetch', async () => new Response([
    'data: {"type":"message_start","message":{"usage":{"input_tokens":24}}}',
    'data: {"type":"content_block_delta","delta":{"type":"thinking_delta","thinking":"推理"}}',
    'data: {"type":"content_block_delta","delta":{"type":"text_delta","text":"正文"}}',
    'data: {"type":"message_delta","delta":{"stop_reason":"max_tokens"},"usage":{"output_tokens":7}}',
    'data: {"type":"message_stop"}',
  ].join('\n\n') + '\n\n', { headers: { 'Content-Type': 'text/event-stream' } }));
  const result = await requestHabitHttp({ ...options, format: 'anthropic', onTrace: event => trace.push(event) });
  assert.equal(result.stop_reason, 'max_tokens');
  assert.equal(result.content, '正文');
  assert.equal(trace.find(event => event.channel === 'reasoning').text, '推理');
  assert.deepEqual(trace.at(-1).usage, { input: 24, output: 7, reasoning: undefined });
});

test('接口不支持流式时显示整包输出，限流时保留状态且不继续发送', async (t) => {
  const modes = [];
  const trace = [];
  t.mock.method(globalThis, 'fetch', async (_url, request) => {
    modes.push(JSON.parse(request.body).stream);
    if (modes.length === 1) return Response.json({ error: { message: 'streaming is not supported' } }, { status: 400 });
    if (modes.length > 2) return Response.json({ error: { message: 'rate limit for private' } }, { status: 429 });
    return Response.json({ choices: [{ message: { content: '完整回复' }, finish_reason: 'stop' }] });
  });
  const result = await requestHabitHttp({ ...options, onTrace: event => trace.push(event) });
  assert.equal(result.content, '完整回复');
  assert.deepEqual(modes, [true, false]);
  assert.deepEqual(trace.filter(event => event.type === 'request').map(event => event.mode), ['stream', 'buffered']);
  await assert.rejects(requestHabitHttp({ ...options, onTrace: event => trace.push(event) }),
    error => error.status === 429 && !error.message.includes('private'));
  assert.deepEqual(modes, [true, false, true]);
  assert.equal(JSON.stringify(trace).includes('private'), false);
});

test('Android 桥接取消后不接收迟到输出', async () => {
  let publish;
  const cancelled = [];
  const trace = [];
  const previous = globalThis.window;
  globalThis.window = { Capacitor: { getPlatform: () => 'android', Plugins: { HabitHttp: {
    request(_input, callback) { publish = callback; },
    async cancel({ id }) { cancelled.push(id); },
  } } } };
  try {
    const controller = new AbortController();
    const result = requestHabitHttp({ ...options, signal: controller.signal, onTrace: event => trace.push(event) });
    publish({ type: 'sent' });
    publish({ type: 'headers', status: 200, contentType: 'text/event-stream' });
    publish({ type: 'chunk', text: 'data: {"choices":[{"delta":{"content":"片段"}}]}\n\n' });
    controller.abort(new Error('timeout'));
    await assert.rejects(result, /timeout/);
    publish({ type: 'chunk', text: 'data: {"choices":[{"delta":{"content":"迟到"}}]}\n\n' });
    assert.equal(cancelled.length, 1);
    assert.deepEqual(trace.map(event => event.type), ['request', 'sent', 'headers', 'bytes', 'output']);
    assert.equal(trace.filter(event => event.type === 'output').length, 1);
  } finally {
    globalThis.window = previous;
  }
});
