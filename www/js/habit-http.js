let nextRequestId = 0;

function safeAddress(url) {
  if (url.startsWith('/')) return url.split(/[?#]/, 1)[0];
  try {
    const address = new URL(url);
    return address.origin + address.pathname;
  } catch (_) {
    return '模型接口';
  }
}

function readNative(plugin, options, signal, receive) {
  const id = String(++nextRequestId);
  return new Promise((resolve, reject) => {
    signal?.throwIfAborted();
    let settled = false;
    const stop = async () => {
      try { await plugin.cancel({ id }); } catch (_) {}
    };
    const finish = (error) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', abort);
      if (error) reject(error);
      else resolve();
    };
    const abort = () => {
      stop();
      finish(signal.reason || new Error('HTTP request cancelled'));
    };
    signal?.addEventListener('abort', abort, { once: true });
    try {
      plugin.request({ ...options, id }, (event, error) => {
        if (settled) return;
        if (error || event?.type === 'error' || event?.type === 'cancelled') {
          finish(new Error(error?.message || event?.message || 'Native HTTP stopped'));
          return;
        }
        if (event?.type === 'done') finish();
        else {
          try {
            if (receive(event)) {
              stop();
              finish();
            }
          } catch (failure) {
            stop();
            finish(failure);
          }
        }
      });
    } catch (error) {
      finish(error);
    }
  });
}

async function readHttp(native, url, headers, payload, signal, timeoutMs, receive) {
  const body = JSON.stringify(payload);
  const connectTimeout = Math.min(15000, Math.ceil(timeoutMs / 4));
  if (native?.HabitHttp) {
    await readNative(native.HabitHttp, { url, headers, body, connectTimeout, readTimeout: timeoutMs }, signal, receive);
    return;
  }
  if (native?.CapacitorHttp) {
    const response = await native.CapacitorHttp.request({
      url, method: 'POST', headers, data: payload, responseType: 'text', connectTimeout, readTimeout: timeoutMs,
    });
    signal?.throwIfAborted();
    receive({ type: 'headers', status: response.status, contentType: '', buffered: true });
    receive({ type: 'chunk', text: typeof response.data === 'string' ? response.data : JSON.stringify(response.data) });
    return;
  }

  const response = await fetch(url, { method: 'POST', headers, body, signal });
  receive({
    type: 'headers', status: response.status, contentType: response.headers.get('content-type') || '',
    requestId: response.headers.get('x-request-id') || response.headers.get('request-id'),
  });
  if (!response.body?.getReader) {
    receive({ type: 'chunk', text: await response.text() });
    return;
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let complete = false;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) { complete = true; break; }
      if (receive({ type: 'chunk', text: decoder.decode(value, { stream: true }) })) return;
    }
    receive({ type: 'chunk', text: decoder.decode() });
  } finally {
    if (!complete) reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}

function streamUnsupported(error) {
  const message = error?.message || '';
  return [400, 422, 501].includes(error?.status) && /\bstream(?:ing)?\b|流式/.test(message.toLowerCase())
    && /unsupported|not supported|not allowed|disabled|must be false|不支持|不允许/i.test(message);
}

export async function requestHabitHttp({ urls, headers, payload, format, model, signal, timeoutMs = 180000, onTrace, reasoning }) {
  const capacitor = globalThis.window?.Capacitor;
  const native = /^https?:\/\//i.test(urls.json) && capacitor?.getPlatform?.() === 'android' && capacitor.Plugins;
  const transport = native?.HabitHttp ? 'Android 原生流式'
    : native?.CapacitorHttp ? 'Android HTTP 桥接' : 'Web Fetch';
  const credentials = Object.entries(headers || {})
    .filter(([name]) => /^(authorization|x-api-key|api-key)$/i.test(name))
    .map(([, value]) => value.replace(/^Bearer\s+/i, '')).filter(Boolean);
  const errorText = (message) => credentials.reduce((value, secret) => value.replaceAll(secret, '…'), String(message)).slice(0, 200);
  const trace = (type, fields = {}) => onTrace?.({ type, at: Date.now(), ...fields });
  const deadline = Date.now() + timeoutMs;
  const request = async (stream) => {
    signal?.throwIfAborted();
    const url = stream ? urls.stream : urls.json;
    const input = { ...payload, stream };
    trace('request', { endpoint: safeAddress(url), protocol: format, mode: stream ? 'stream' : 'buffered', model, transport,
      reasoningConfig: reasoning,
      input: JSON.stringify(input, null, 2) });
    let status;
    let isSse = false;
    let hasBytes = false;
    let buffer = '';
    let buffered = '';
    let dataLines = [];
    let content = '';
    let stopReason = null;
    let endSeen = false;
    let usage = {};

    const append = (channel, text) => {
      if (!text || typeof text !== 'string') return;
      if (channel === 'content') content += text;
      trace('output', { channel, text });
    };
    const consume = (line) => {
      if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart());
      if (line || !dataLines.length) return;
      const value = dataLines.join('\n');
      dataLines = [];
      if (value === '[DONE]') { endSeen = true; return; }
      const event = JSON.parse(value);
      if (event.error) throw new Error(errorText(event.error.message || '模型流式响应异常'));
      if (format === 'anthropic') {
        if (event.type === 'content_block_start') {
          append('content', event.content_block?.text);
          append('reasoning', event.content_block?.thinking);
        }
        if (event.type === 'content_block_delta') {
          append('content', event.delta?.text);
          append('reasoning', event.delta?.thinking);
        }
        if (event.type === 'message_stop') endSeen = true;
        stopReason = event.delta?.stop_reason || stopReason;
        usage = { ...usage, ...event.message?.usage, ...event.usage };
      } else {
        const choice = event.choices?.[0];
        append('content', choice?.delta?.content);
        append('reasoning', choice?.delta?.reasoning_content || choice?.delta?.reasoning);
        stopReason = choice?.finish_reason || stopReason;
        if (event.usage) usage = event.usage;
      }
    };

    try {
      const requestHeaders = { Accept: stream ? 'text/event-stream, application/json' : 'application/json', ...headers };
      await readHttp(native, url, requestHeaders, input, signal, Math.max(1, deadline - Date.now()), (event) => {
        if (event.type === 'sent') { trace('sent'); return; }
        if (event.type === 'headers') {
          status = event.status;
          isSse = status >= 200 && status < 300 && !!event.contentType?.includes('text/event-stream');
          trace('headers', { status, requestId: event.requestId, buffered: event.buffered || !isSse });
          return;
        }
        if (!event.text) return;
        if (!hasBytes) { trace('bytes'); hasBytes = true; }
        if (!isSse) {
          buffered += event.text;
          return;
        }
        buffer += event.text;
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          consume(line.replace(/\r$/, ''));
          if (endSeen) return true;
        }
      });
      signal?.throwIfAborted();
      if (status < 200 || status >= 300) {
        let message = buffered;
        let parameter;
        try {
          const response = JSON.parse(buffered);
          message = response.error?.message || response.message || response.body || buffered;
          parameter = response.error?.param || response.param;
        } catch (_) {}
        throw Object.assign(new Error(`模型请求失败 (${status}): ${errorText(message)}`), { status, parameter });
      }
      if (isSse) {
        if (!endSeen) {
          consume(buffer.replace(/\r$/, ''));
          consume('');
        }
        if (!endSeen && !stopReason) throw new Error('unexpected end of stream before model completion');
      } else {
        const response = JSON.parse(buffered);
        if (response?.error) throw new Error(errorText(response.error.message || '模型响应异常'));
        if (format === 'anthropic') {
          for (const part of response?.content || []) {
            append('content', part.text);
            append('reasoning', part.thinking);
          }
          stopReason = response?.stop_reason || null;
        } else {
          const choice = response?.choices?.[0];
          append('reasoning', choice?.message?.reasoning_content || choice?.message?.reasoning);
          append('content', choice?.message?.content);
          stopReason = choice?.finish_reason || null;
        }
        usage = response?.usage || {};
      }
      const outputUsage = {
        input: usage.prompt_tokens ?? usage.input_tokens,
        output: usage.completion_tokens ?? usage.output_tokens,
        reasoning: usage.completion_tokens_details?.reasoning_tokens ?? usage.reasoning_tokens,
      };
      trace('done', { stopReason, usage: outputUsage });
      return { role: 'assistant', content, model, stop_reason: stopReason };
    } catch (error) {
      if (!signal?.aborted) trace('error', { status: error?.status, message: errorText(error?.message || '请求失败') });
      throw error;
    }
  };

  const canStream = !native?.CapacitorHttp || !!native.HabitHttp;
  try {
    return await request(canStream);
  } catch (error) {
    if (!canStream || !streamUnsupported(error)) throw error;
    return request(false);
  }
}
