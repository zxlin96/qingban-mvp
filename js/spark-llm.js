// spark-llm.js
// 大模型适配器 — 支持 OpenAI 和 Anthropic 两种 API 格式
//  - APK 模式: window.QINGBAN_CONFIG 存在时直连(支持讯飞OpenAI格式 / Kimi Anthropic格式)
//  - 开发模式: 走后端代理 /api/chat (node server.js)
// 与 MockLLM 接口一致,可直接替换。LLMService 的 Function Calling 循环无需改动。

import { DietRecorder } from './diet-recorder.js';
import { BODY_METRICS } from './body-metrics-schema.js';
import { requestHabitHttp } from './habit-http.js';
import { habitReasoning, isHabitReasoningRejected } from './habit-reasoning.js';

const bodyReportFields = Object.entries(BODY_METRICS).map(([key, { label, unit, aliases }]) =>
  key + '=' + [label, ...(aliases ?? [])].join('/') + (unit ? '（' + unit + '）' : '')).join('、');

export class SparkLLM {
  constructor() {
    this.callCount = 0;
    this.endpoint = '/api/chat';
    this.streamEndpoint = '/api/chat/stream';
    this._refreshConn();
  }

  // 动态刷新连接配置 — 优先用 QINGBAN_SETTINGS 的连接参数，回退到 QINGBAN_CONFIG
  // 用户在设置 UI 改了 baseURL/apiKey/apiFormat 后立即生效，无需重新初始化
  _refreshConn() {
    const cfg = (typeof window !== 'undefined') ? window.QINGBAN_CONFIG : null;
    const s = (typeof window !== 'undefined' && window.QINGBAN_SETTINGS) || {};
    const apiKey = s.apiKey || (cfg && cfg.apiKey) || '';
    const baseURL = (s.apiBaseURL || (cfg && cfg.baseURL) || '').replace(/\/$/, '');
    const apiFormat = s.apiFormat || (cfg && cfg.apiFormat) || 'openai';
    this.apkMode = !!(apiKey && apiKey !== 'your-coding-plan-api-key');
    if (this.apiKey !== apiKey) this._rejectedHabitReasoning = null;
    this.apiKey = apiKey;
    // 直连（apkMode）才有 baseURL 的意义；无用户 Key 时一律走本地代理（v3.25.0 修复：
    // 此前用户只填 apiBaseURL 不填 Key，非流式调用会直接打到该地址并因无鉴权 401，
    // 而普通聊天走流式本地代理正常，问题被掩盖）
    this.baseURL = this.apkMode ? baseURL : '';
    this.model = (cfg && cfg.model) || 'k3';
    this.apiFormat = apiFormat;
  }

  // 解析自定义请求头（JSON 字符串 → 对象，解析失败返回空对象）
  _getCustomHeaders() {
    const s = (typeof window !== 'undefined' && window.QINGBAN_SETTINGS) || {};
    if (!s.customHeaders) return {};
    try { return JSON.parse(s.customHeaders); } catch (_) { return {}; }
  }

  _openaiHeaders() {
    return { Authorization: `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', ...this._getCustomHeaders() };
  }

  _anthropicHeaders() {
    return { 'x-api-key': this.apiKey, 'anthropic-version': '2023-06-01',
      'Content-Type': 'application/json', ...this._getCustomHeaders() };
  }

  // OpenAI chat completions 目标地址（v3.25.0）
  // - baseURL 为空 → 开发模式走本地代理端点 this.endpoint（/api/chat），修复此前拼成 "/chat/completions"
  //   打到静态文件处理器必 404 的问题（该路径下习惯学习/宠物心声/明信片等非流式调用全部失败）
  // - baseURL 仅域名（无路径）→ 补 OpenAI 约定的 /v1 前缀（如 https://api.moonshot.cn → /v1/chat/completions）
  // - baseURL 已带路径（如 https://api.kimi.com/coding）→ 维持拼接（/coding/chat/completions）
  _openaiChatUrl() {
    const base = (this.baseURL || '').replace(/\/$/, '');
    if (!base) return this.endpoint; // 本地代理
    try {
      const pathname = new URL(base).pathname;
      if (!pathname || pathname === '/') return `${base}/v1/chat/completions`;
    } catch (_) { /* 非法 URL 按原拼接让请求层报错 */ }
    return `${base}/chat/completions`;
  }

  async _chatHabit(payload, { url, streamUrl = url, headers, format }, context) {
    const baseURL = this.baseURL;
    const settings = window.QINGBAN_SETTINGS || {};
    const { params, requested, sent, field } = habitReasoning({
      baseURL, format, model: payload.model || '', effort: settings.habitReasoningEffort, style: settings.habitReasoningStyle,
      maxTokens: payload.max_completion_tokens ?? payload.max_tokens,
    });
    const { signal, requestTimeoutMs, onTrace } = context;
    const deadline = requestTimeoutMs == null ? null : Date.now() + requestTimeoutMs;
    const send = (body, reasoning) => {
      signal?.throwIfAborted();
      const timeoutMs = deadline === null ? undefined : Math.max(1, deadline - Date.now());
      if (onTrace) return requestHabitHttp({ urls: { json: url, stream: streamUrl }, headers, payload: body,
        format, model: body.model || null, signal, timeoutMs, onTrace, reasoning });
      return format === 'anthropic'
        ? this._request_anthropic(body, context.retries, timeoutMs, signal, true)
        : this._request_openai(body, context.retries, timeoutMs, signal, !!baseURL);
    };

    if (!field) return send(payload, { requested });
    const key = JSON.stringify([baseURL, format, payload.model, params]);
    if (this._rejectedHabitReasoning === key) return send(payload, { requested, fallback: true });
    try {
      return await send({ ...payload, ...params }, { requested, sent, field });
    } catch (error) {
      signal?.throwIfAborted();
      if (!isHabitReasoningRejected(error, params)) throw error;
      this._rejectedHabitReasoning = key;
      return send(payload, { requested, fallback: true });
    }
  }

  async _postJson(url, headers, payload, signal, nativeTimeoutMs) {
    const capacitor = globalThis.window?.Capacitor;
    const http = nativeTimeoutMs && capacitor?.getPlatform?.() === 'android' && capacitor.Plugins?.CapacitorHttp;
    if (http?.request) {
      // Android 的 fetch 桥接不向原生传递 AbortSignal，直接为这类后台请求设置原生超时。
      const response = await http.request({
        url, method: 'POST', headers, data: payload, responseType: 'text',
        connectTimeout: Math.min(15000, Math.ceil(nativeTimeoutMs / 4)),
        readTimeout: nativeTimeoutMs,
      });
      signal.throwIfAborted();
      const body = typeof response.data === 'string' ? response.data : JSON.stringify(response.data);
      return { status: response.status, ok: response.status >= 200 && response.status < 300, body };
    }
    const trace = this.settlementTrace;
    const report = (type, values = {}) => trace?.({ type, at: Date.now(), ...values });
    report('request');
    try {
      const response = await fetch(url, { method: 'POST', headers, body: JSON.stringify(payload), signal,
        ...(trace && globalThis.window?.settlementHost && { onNativeStage: report }) });
      report('headers', { status: response.status, requestId: response.headers?.get('x-request-id') || response.headers?.get('request-id') });
      const body = await response.text();
      if (trace && response.ok) {
        try {
          const data = JSON.parse(body);
          const message = data.choices?.[0]?.message;
          if (message?.reasoning_content || data.content?.some?.(part => part.type === 'thinking')) report('output', { channel: 'reasoning' });
          if (message?.content || data.content?.some?.(part => part.type === 'text')) report('output', { channel: 'content' });
        } catch (_) {}
      }
      report(response.ok ? 'done' : 'error', { status: response.status });
      return { status: response.status, ok: response.ok, body };
    } catch (error) {
      report(error.name === 'AbortError' || signal?.aborted ? 'timeout' : 'error');
      throw error;
    }
  }

  // 统一的 HTTP 请求 — 带重试机制与整体超时保护
  async _request_openai(payload, retries, timeoutMs, signal, useNativeTimeout = false) {
    const s = (typeof window !== 'undefined' && window.QINGBAN_SETTINGS) || {};
    if (retries === undefined) retries = this.settlementSignal ? 0 : s.retryCount ?? 30;
    signal ??= this.settlementSignal;
    if (timeoutMs === undefined) timeoutMs = (s.requestTimeout || 120) * 1000;
    let lastError = null;
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    // 目标地址（v3.25.0 修复）：baseURL 为空 → 本地代理端点（开发模式，模型由服务端指定）；
    // 仅域名（无路径）→ 按 OpenAI 约定补 /v1/chat/completions（用户常直接粘贴 https://api.moonshot.cn 这类根地址）；
    // 已带路径（如 /coding、/v1）→ 维持原拼接行为
    const targetUrl = this._openaiChatUrl();
    try {
      for (let attempt = 0; attempt <= retries; attempt++) {
        signal?.throwIfAborted();
        try {
          const headers = this._openaiHeaders();
          const resp = await this._postJson(targetUrl, headers, payload, controller.signal, useNativeTimeout && timeoutMs);
          const text = resp.body;
          if (!resp.ok) {
            let msg = text;
            let parameter;
            try {
              const j = JSON.parse(text);
              msg = j.error?.message || j.message || text;
              parameter = j.error?.param || j.param;
            } catch (_) {}
            if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
              const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
              console.warn(`[LLM] ${resp.status}，${wait}ms 后重试 (${attempt + 1}/${retries})`);
              await new Promise(r => setTimeout(r, wait));
              continue;
            }
            throw Object.assign(new Error(`模型请求失败 (${resp.status}): ${String(msg).slice(0, 200)}`), { status: resp.status, parameter });
          }
          return JSON.parse(text);
        } catch (e) {
          lastError = e;
          // 整体超时（AbortController.abort）— 直接放弃，不再重试
          if (e.name === 'AbortError') {
            throw new Error(`请求超时（${Math.round(timeoutMs / 1000)}s 无响应），已自动取消，请重试`);
          }
          const isNetworkError = /failed to fetch|network/i.test(String(e?.message ?? e));
          if (isNetworkError && attempt < retries) {
            const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
            console.warn(`[LLM] 网络错误，${wait}ms 后重试 (${attempt + 1}/${retries}): ${e.message}`);
            await new Promise(r => setTimeout(r, wait));
            continue;
          }
          throw e;
        }
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abort);
    }
    throw lastError || new Error('LLM 请求失败（重试耗尽）');
  }

  // Anthropic 格式请求
  async _request_anthropic(payload, retries, timeoutMs, signal, useNativeTimeout = false) {
    const s = (typeof window !== 'undefined' && window.QINGBAN_SETTINGS) || {};
    if (retries === undefined) retries = this.settlementSignal ? 0 : s.retryCount ?? 30;
    signal ??= this.settlementSignal;
    if (timeoutMs === undefined) timeoutMs = (s.requestTimeout || 120) * 1000;
    let lastError = null;
    signal?.throwIfAborted();
    const controller = new AbortController();
    const abort = () => controller.abort(signal.reason);
    signal?.addEventListener('abort', abort, { once: true });
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      for (let attempt = 0; attempt <= retries; attempt++) {
        signal?.throwIfAborted();
        try {
          const headers = this._anthropicHeaders();
          const resp = await this._postJson(`${this.baseURL}/v1/messages`, headers, payload, controller.signal, useNativeTimeout && timeoutMs);
          const text = resp.body;
          if (!resp.ok) {
            let msg = text;
            let parameter;
            try {
              const j = JSON.parse(text);
              msg = j.error?.message || j.message || text;
              parameter = j.error?.param || j.param;
            } catch (_) {}
            if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
              const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
              console.warn(`[LLM] ${resp.status}，${wait}ms 后重试 (${attempt + 1}/${retries})`);
              await new Promise(r => setTimeout(r, wait));
              continue;
            }
            throw Object.assign(new Error(`模型请求失败 (${resp.status}): ${String(msg).slice(0, 200)}`), { status: resp.status, parameter });
          }
          return JSON.parse(text);
        } catch (e) {
          lastError = e;
          // 整体超时（AbortController.abort）— 直接放弃，不再重试
          if (e.name === 'AbortError') {
            throw new Error(`请求超时（${Math.round(timeoutMs / 1000)}s 无响应），已自动取消，请重试`);
          }
          const isNetworkError = /failed to fetch|network/i.test(String(e?.message ?? e));
          if (isNetworkError && attempt < retries) {
            const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
            console.warn(`[LLM] 网络错误，${wait}ms 后重试 (${attempt + 1}/${retries}): ${e.message}`);
            await new Promise(r => setTimeout(r, wait));
            continue;
          }
          throw e;
        }
      }
    } finally {
      clearTimeout(timeoutId);
      signal?.removeEventListener('abort', abort);
    }
    throw lastError || new Error('LLM 请求失败（重试耗尽）');
  }

  // 流式请求的 fetch — 带连接超时(30s)和网络错误重试(3次)
  async _fetchStreamWithRetry(url, options, retries = 3) {
    let lastError = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        const controller = new AbortController();
        const timeoutId = setTimeout(() => controller.abort(), 30000);

        const resp = await fetch(url, { ...options, signal: controller.signal });
        clearTimeout(timeoutId);

        if (!resp.ok) {
          const text = await resp.text();
          let msg = text;
          try { msg = JSON.parse(text).error?.message || text; } catch (_) {}

          // 429 或 5xx 重试
          if ((resp.status === 429 || resp.status >= 500) && attempt < retries) {
            const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
            console.warn(`[LLM Stream] ${resp.status}，${wait}ms 后重试 (${attempt + 1}/${retries})`);
            await new Promise(r => setTimeout(r, wait));
            continue;
          }
          throw new Error(`模型请求失败 (${resp.status}): ${String(msg).slice(0, 200)}`);
        }

        return resp;
      } catch (e) {
        lastError = e;
        const isNetworkError = e.message.includes('Failed to fetch') ||
                               e.message.includes('NetworkError') ||
                               e.message.includes('network') ||
                               e.name === 'AbortError';

        if (isNetworkError && attempt < retries) {
          const wait = Math.min(1000 * Math.pow(2, Math.min(attempt, 6)), 10000);
          console.warn(`[LLM Stream] 网络错误，${wait}ms 后重试 (${attempt + 1}/${retries}): ${e.message}`);
          await new Promise(r => setTimeout(r, wait));
          continue;
        }
        throw e;
      }
    }
    throw lastError || new Error('LLM 流式请求失败（重试耗尽）');
  }

  // 带超时的 reader.read() — 防止流式读取无限挂起
  async _readWithTimeout(reader, timeoutMs = 90000) {
    let timeoutId;
    const timeoutPromise = new Promise((_, reject) => {
      timeoutId = setTimeout(() => reject(new Error('Stream read timeout')), timeoutMs);
    });
    try {
      return await Promise.race([reader.read(), timeoutPromise]);
    } finally {
      clearTimeout(timeoutId);
    }
  }

  // 检测 messages 中是否包含图片
  _hasImages(messages) {
    return messages.some(m => {
      if (Array.isArray(m.content)) {
        return m.content.some(c => c.type === 'image_url' || c.type === 'image');
      }
      return false;
    });
  }

  // ===== OpenAI → Anthropic 格式转换 =====

  // 将 OpenAI messages 转为 Anthropic 格式（提取 system，转换 tool 消息）
  _convertToAnthropicMessages(messages) {
    let system = '';
    const anthropicMessages = [];

    for (const msg of messages) {
      if (msg.role === 'system') {
        // 提取 system prompt
        system += (system ? '\n\n' : '') + (typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content));
        continue;
      }

      if (msg.role === 'tool') {
        // OpenAI tool result → Anthropic tool_result
        anthropicMessages.push({
          role: 'user',
          content: [{
            type: 'tool_result',
            tool_use_id: msg.tool_call_id,
            content: msg.content
          }]
        });
        continue;
      }

      if (msg.role === 'assistant' && msg.tool_calls) {
        // OpenAI assistant with tool_calls → Anthropic assistant with tool_use
        const content = [];
        if (msg.content) {
          content.push({ type: 'text', text: msg.content });
        }
        for (const tc of msg.tool_calls) {
          content.push({
            type: 'tool_use',
            id: tc.id,
            name: tc.function.name,
            input: typeof tc.function.arguments === 'string' ? JSON.parse(tc.function.arguments) : tc.function.arguments
          });
        }
        anthropicMessages.push({ role: 'assistant', content });
        continue;
      }

      // 普通消息 — 处理图片内容
      if (msg.role === 'user' && Array.isArray(msg.content)) {
        const content = msg.content.map(c => SparkLLM._imageUrlToAnthropic(c));
        anthropicMessages.push({ role: msg.role, content });
        continue;
      }

      // 纯文本消息
      anthropicMessages.push({
        role: msg.role,
        content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content)
      });
    }

    return { system, messages: anthropicMessages };
  }

  // 将 OpenAI tools 转为 Anthropic tools 格式
  _convertToAnthropicTools(tools) {
    if (!tools || !Array.isArray(tools)) return undefined;
    return tools.map(t => ({
      name: t.function.name,
      description: t.function.description,
      input_schema: t.function.parameters
    }));
  }

  // 将 Anthropic 响应转回 OpenAI 格式（供 LLMService 使用）
  _convertFromAnthropicResponse(data, modelName) {
    const contentParts = Array.isArray(data?.content) ? data.content : [];
    let textContent = '';
    const toolCalls = [];

    for (const part of contentParts) {
      if (part.type === 'text') {
        textContent += part.text;
      } else if (part.type === 'tool_use') {
        toolCalls.push({
          id: part.id,
          type: 'function',
          function: {
            name: part.name,
            arguments: JSON.stringify(part.input)
          }
        });
      }
    }

    const usage = data?.usage || {};
    return {
      role: 'assistant',
      content: textContent,
      tool_calls: toolCalls.length > 0 ? toolCalls : null,
      stop_reason: data?.stop_reason ?? null,
      model: modelName,
      usage: {
        prompt_tokens: usage.input_tokens || 0,
        completion_tokens: usage.output_tokens || 0,
        total_tokens: (usage.input_tokens || 0) + (usage.output_tokens || 0)
      }
    };
  }

  // OpenAI image_url 部件 → Anthropic image 部件（data URL 转 base64 source；非 data URL 降级为文字占位）
  static _imageUrlToAnthropic(c) {
    if (c.type !== 'image_url') return c;
    const url = c.image_url?.url || '';
    const match = url.match(/^data:(image\/\w+);base64,(.+)$/);
    if (match) {
      return { type: 'image', source: { type: 'base64', media_type: match[1], data: match[2] } };
    }
    return { type: 'text', text: '[图片]' };
  }

  // ===== 图片预识别 — 两阶段发送的第一阶段 =====
  // 图片单独发给视觉模型：不带主对话系统提示词（省掉整个固定前缀），仅一句识别指令
  // + 可选轻量辅助上下文（用户附言/食物种类清单/当日对话，由调用方构建，context 参数传入）；
  // 返回识别文字后由调用方与用户文字合并为纯文本消息走主对话（文本模型、无图片重复编码）。
  // 失败抛错，由调用方回退为「原图+文字」直发。max_tokens 给 4096 余量（thinking 模式会消耗输出 token）。
  static RECOGNIZE_HINT = `请识别图片内容。体脂报告或体重秤照片按每笔输出单行 [[body-report]] 后紧接 JSON。date 使用图上明确测量日期 YYYY-MM-DD，time 使用测量时间 HH:mm，不取状态栏。reportSource 仅图上写明阿福和沃莱时用 afu-welland，否则 report。报告明确展示品牌或型号时将原文写入 reportName。metrics 对象仅填写图上明确列出的数字，按单位换算，保留精度，无值省略，要按含义和单位区分体重百分比与质量。支持 ${bodyReportFields}。不从聊天推断，不自行补算，不把建议摄入当基础代谢。不输出代码围栏或额外描述。若为食物：按「1. 名称｜估算分量｜~热量kcal｜蛋白Xg/碳水Xg/脂肪Xg」格式逐样列出图中每个菜品/食物，一行一样、宁多勿漏（饮品、配菜、调料也算），最后给一行「合计｜~总热量kcal｜蛋白/碳水/脂肪」；拿不准的菜品写最接近的常见菜名并加（推测）标注，不要因为不确定而只给总数。若为运动或其他图，客观描述关键信息。只输出识别结果，不要给建议。`;

  // 组装图片识别辅助上下文（纯函数，可单测）。
  // 用户附言（随图发送的文字）放最前——用户点明的关注点对识别最关键；
  // 食物清单、今日对话依次附后。空段跳过，全空返回 ''（调用方按零上下文识别）。
  static buildRecognitionContext({ userText = '', foodTypesMd = '', historyLines = [] } = {}) {
    const parts = [];
    const t = String(userText || '').trim();
    if (t) parts.push(`【用户附言（随图发送，识别时请结合）】\n${t}`);
    const ft = String(foodTypesMd || '').trim();
    if (ft) parts.push(`【用户食物种类清单（识别时优先对照）】\n${ft}`);
    if (Array.isArray(historyLines) && historyLines.length > 0) {
      parts.push(`【今日对话记录】\n${historyLines.join('\n')}`);
    }
    return parts.join('\n\n');
  }

  async recognizeImages(images, { retries = 2, timeoutMs = 60000, context = '' } = {}) {
    this._refreshConn();
    const settings = window.QINGBAN_SETTINGS || {};
    const visionModel = settings.visionModel || 'k3';
    const imgs = (images || []).filter(Boolean);
    if (imgs.length === 0) return '';

    const imagesBySource = await Promise.all(imgs.map(url => DietRecorder.splitForRecognition(url)));
    const segmented = imagesBySource.some(parts => parts.length > 1);
    const content = [{ type: 'text', text: SparkLLM.RECOGNIZE_HINT + (segmented
      ? ' 同一编号的长图分段有重叠，请合起来识别，每笔测量只输出一次。' : '') }];
    for (const [imageIndex, parts] of imagesBySource.entries()) {
      for (const [partIndex, url] of parts.entries()) {
        if (segmented) content.push({ type: 'text', text: `图 ${imageIndex + 1} · ${partIndex + 1}/${parts.length}` });
        content.push({ type: 'image_url', image_url: { url } });
      }
    }
    const sysMessages = context ? [{ role: 'system', content: context }] : [];

    if (this.apkMode && this.apiFormat === 'anthropic') {
      const payload = {
        model: visionModel,
        max_tokens: 4096,
        messages: [{ role: 'user', content: content.map(c => SparkLLM._imageUrlToAnthropic(c)) }],
        temperature: 0.2
      };
      // Anthropic 协议的 system 是顶层字段，不是 messages 里的 system 角色
      if (context) payload.system = context;
      const data = await this._request_anthropic(payload, retries, timeoutMs);
      return (data.content || []).filter(c => c.type === 'text').map(c => c.text).join('').trim();
    }

    if (this.apkMode) {
      const payload = { model: visionModel, messages: [...sysMessages, { role: 'user', content }], max_tokens: 4096, temperature: 0.2 };
      const data = await this._request_openai(payload, retries, timeoutMs);
      return (data.choices?.[0]?.message?.content || '').trim();
    }

    // 开发模式 — 走后端代理 /api/chat（OpenAI 格式，模型由服务端指定）
    const resp = await fetch(this.endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ messages: [...sysMessages, { role: 'user', content }], max_tokens: 4096 })
    });
    const respText = await resp.text();
    if (!resp.ok) throw new Error(`图片识别请求失败 (${resp.status}): ${String(respText).slice(0, 200)}`);
    return JSON.parse(respText).choices?.[0]?.message?.content?.trim() || '';
  }

  // 主入口 — 供 LLMService.chat() 调用
  async chat(messages, tools, context) {
    this.callCount++;
    this._refreshConn();
    const settings = window.QINGBAN_SETTINGS || {};
    const hasImages = this._hasImages(messages);
    const visionModel = settings.visionModel || 'k3';
    const chatModel = settings.chatModel || 'k3';
    const modelName = hasImages ? visionModel : chatModel;
    const temperature = settings.temperature ?? 0.7;
    const imgTimeoutMs = hasImages ? Math.max((settings.requestTimeout || 120) * 1000, 180000) : undefined;
    const habitRefresh = context?.task === 'habit_refresh';
    const timeoutMs = context?.requestTimeoutMs ?? imgTimeoutMs;
    const onTrace = habitRefresh && context.onTrace;
    const maxTokens = context?.maxOutputTokens || settings.maxOutputTokens || window.QINGBAN_CONFIG?.maxOutputTokens || 8192;

    console.log(`[LLM] 使用模型: ${modelName} (图片: ${hasImages ? '是' : '否'}) 格式: ${this.apiFormat} 温度: ${temperature}`);

    let data;
    const emitSent = () => {
      if (context?.task !== 'habit_refresh' && typeof window !== 'undefined' && window.dispatchEvent) {
        try { window.dispatchEvent(new CustomEvent('qb-llm-stage', { detail: { stage: 'sent', hasImages } })); } catch (_) {}
      }
    };

    if (this.apkMode && this.apiFormat === 'anthropic') {
      // ===== Anthropic 格式 =====
      const { system, messages: anthropicMessages } = this._convertToAnthropicMessages(messages);
      const anthropicTools = this._convertToAnthropicTools(tools);

      const payload = {
        model: modelName,
        max_tokens: maxTokens,
        system: system || undefined,
        messages: anthropicMessages,
        temperature: habitRefresh && /^https:\/\/api\.anthropic\.com(?=[:/]|$)/i.test(this.baseURL) ? undefined : temperature,
        tools: anthropicTools,
      };
      if (habitRefresh) {
        data = await this._chatHabit(payload, { url: `${this.baseURL}/v1/messages`, headers: this._anthropicHeaders(),
          format: 'anthropic' }, context);
        if (onTrace) return data;
      } else {
        emitSent();
        data = await this._request_anthropic(payload, context?.retries, timeoutMs, context?.signal);
      }

      return this._convertFromAnthropicResponse(data, modelName);

    } else if (this.apkMode) {
      // ===== OpenAI 格式（讯飞等） =====
      const deepSeekHabit = habitRefresh && /^https:\/\/api\.deepseek\.com(?=[:/]|$)/i.test(this.baseURL);
      const openAiReasoningModel = habitRefresh && /^https:\/\/api\.openai\.com(?=[:/]|$)/i.test(this.baseURL)
        && /^(?:o[134]|gpt-[56])(?=[.-]|$)/i.test(modelName);
      const payload = {
        messages,
        tools: tools || undefined,
        model: modelName,
        ...(openAiReasoningModel ? { max_completion_tokens: maxTokens } : { temperature, max_tokens: maxTokens }),
        ...(deepSeekHabit && !context.plainFormat && { response_format: { type: 'json_object' } }),
      };
      if (habitRefresh) {
        data = await this._chatHabit(payload, { url: this._openaiChatUrl(), headers: this._openaiHeaders(), format: 'openai' }, context);
        if (onTrace) return data;
      } else {
        emitSent();
        data = await this._request_openai(payload, context?.retries, timeoutMs, context?.signal);
      }

      const choice = data?.choices?.[0];
      const message = choice?.message || {};
      const usage = data?.usage || {};
      return {
        role: 'assistant',
        content: message.content ?? '',
        tool_calls: message.tool_calls || null,
        stop_reason: choice?.finish_reason ?? null,
        model: modelName,
        usage: {
          prompt_tokens: usage.prompt_tokens || usage.input_tokens || 0,
          completion_tokens: usage.completion_tokens || usage.output_tokens || 0,
          total_tokens: usage.total_tokens || (usage.prompt_tokens || 0) + (usage.completion_tokens || 0)
        }
      };

    } else {
      // ===== 开发模式（后端代理） =====
      const payload = { messages, tools: tools || undefined, max_tokens: context?.maxOutputTokens };
      if (onTrace) return this._chatHabit(payload, { url: this.endpoint, streamUrl: this.streamEndpoint,
        headers: { 'Content-Type': 'application/json' }, format: 'openai' }, context);

      try {
        emitSent();
        data = await this._request_openai(payload, context?.retries, timeoutMs, context?.signal);
      } catch (e) {
        if (e.message.includes('Failed to fetch')) {
          throw new Error('无法连接后端代理,请先运行 `node server.js`(或 npm start)');
        }
        throw e;
      }

      const choice = data?.choices?.[0];
      const message = choice?.message || {};
      const usage = data?.usage || {};
      return {
        role: 'assistant',
        content: message.content ?? '',
        tool_calls: message.tool_calls || null,
        stop_reason: choice?.finish_reason ?? null,
        model: modelName,
        usage: {
          prompt_tokens: usage.prompt_tokens || 0,
          completion_tokens: usage.completion_tokens || 0,
          total_tokens: usage.total_tokens || 0
        }
      };
    }
  }

  // ===== 流式请求 — SSE 解析 =====

  // 流式版 chat — onChunk(text) 在每个文本增量时回调
  // onThinkingChunk(text) 在思考增量时回调（可选）
  // 返回格式与 chat() 一致: { content, tool_calls, model, usage }
  async chatStream(messages, tools, context, onChunk, onThinkingChunk) {
    this.callCount++;
    this._refreshConn();
    const settings = window.QINGBAN_SETTINGS || {};
    const hasImages = this._hasImages(messages);
    const visionModel = settings.visionModel || 'k3';
    const chatModel = settings.chatModel || 'k3';
    const modelName = hasImages ? visionModel : chatModel;
    const temperature = settings.temperature ?? 0.7;

    console.log(`[LLM Stream] 模型: ${modelName} 图片: ${hasImages} 格式: ${this.apiFormat}`);

    // 通知 APP 层：请求已真正发出（状态条从「准备中」切到「等待服务端响应」）
    if (typeof window !== 'undefined' && window.dispatchEvent) {
      try { window.dispatchEvent(new CustomEvent('qb-llm-stage', { detail: { stage: 'sent', hasImages } })); } catch (_) {}
    }

    if (this.apkMode && this.apiFormat === 'anthropic') {
      return await this._streamAnthropic(messages, tools, modelName, temperature, settings, onChunk, onThinkingChunk);
    } else if (this.apkMode) {
      return await this._streamOpenAI(messages, tools, modelName, temperature, settings, onChunk, false);
    } else {
      return await this._streamOpenAI(messages, tools, modelName, temperature, settings, onChunk, true);
    }
  }

  // OpenAI 格式流式（APK 直连或代理）
  async _streamOpenAI(messages, tools, modelName, temperature, settings, onChunk, isProxy) {
    const baseMax = settings.maxOutputTokens || window.QINGBAN_CONFIG?.maxOutputTokens || 8192;
    const payload = isProxy
      ? { messages, tools: tools || undefined, max_tokens: baseMax }
      : { messages, tools: tools || undefined, model: modelName, temperature, stream: true, max_tokens: baseMax };

    const url = isProxy ? this.streamEndpoint : `${this.baseURL}/chat/completions`;
    const headers = isProxy
      ? { 'Content-Type': 'application/json' }
      : { 'Authorization': `Bearer ${this.apiKey}`, 'Content-Type': 'application/json', ...this._getCustomHeaders() };

    const resp = await this._fetchStreamWithRetry(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload)
    });

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let toolCalls = [];
    let usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    let stopReason = null;

    try {
    while (true) {
      const { done, value } = await this._readWithTimeout(reader);
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop(); // 保留最后不完整的行

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;

        // 兼容 "data: {...}" 和 "data:{...}" 两种格式
        const data = trimmed.slice(5).trimStart();
        if (data === '[DONE]') continue;

        try {
          const json = JSON.parse(data);
          const choice = json.choices?.[0];
          const delta = choice?.delta;

          if (delta) {
            // 文本增量
            if (delta.content) {
              content += delta.content;
              if (onChunk) onChunk(delta.content);
            }
            // 工具调用增量
            if (delta.tool_calls) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index || 0;
                if (!toolCalls[idx]) {
                  toolCalls[idx] = {
                    id: tc.id || `call-${idx}`,
                    type: 'function',
                    function: { name: '', arguments: '' }
                  };
                }
                if (tc.function?.name) toolCalls[idx].function.name = tc.function.name;
                if (tc.function?.arguments) toolCalls[idx].function.arguments += tc.function.arguments;
              }
            }
          }

          // usage 可能在最后一个 chunk
          if (json.usage) {
            usage = {
              prompt_tokens: json.usage.prompt_tokens || 0,
              completion_tokens: json.usage.completion_tokens || 0,
              total_tokens: json.usage.total_tokens || 0
            };
          }
          // 捕获 finish_reason（OpenAI 格式的 stop_reason）
          if (choice?.finish_reason) {
            stopReason = choice.finish_reason;
          }
        } catch (_) {
          // 忽略解析错误的行
        }
      }
    }
    } catch (streamErr) {
      // 流式读取中断（后台切换、网络波动等）— 返回已收到的部分内容
      console.warn('[LLM Stream] 流式读取中断:', streamErr.message);
      if (content || toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: content + (content ? '\n\n⚠️ （网络中断，回复可能不完整，可点击重试）' : '⚠️ 网络中断，请重试'),
          tool_calls: toolCalls.length > 0 ? toolCalls : null,
          model: modelName,
          usage,
          stop_reason: 'error'
        };
      }
      throw streamErr;
    }

    // 清理 buffer 中剩余数据
    if (buffer.trim().startsWith('data:')) {
      const data = buffer.trim().slice(5).trimStart();
      if (data !== '[DONE]') {
        try {
          const json = JSON.parse(data);
          const delta = json.choices?.[0]?.delta;
          if (delta?.content) {
            content += delta.content;
            if (onChunk) onChunk(delta.content);
          }
          if (json.usage) {
            usage = {
              prompt_tokens: json.usage.prompt_tokens || 0,
              completion_tokens: json.usage.completion_tokens || 0,
              total_tokens: json.usage.total_tokens || 0
            };
          }
        } catch (_) {}
      }
    }

    if (stopReason === 'max_tokens') {
      console.warn('[LLM Stream] OpenAI max_tokens 截断诊断:', {
        model: modelName,
        hasImages: this._hasImages(messages),
        contentLen: content.length,
        toolCallsLen: toolCalls.length,
        tools: toolCalls.map(t => ({ name: t.function.name, argsLen: t.function.arguments.length })),
        usage,
        stopReason
      });
    }

    return {
      role: 'assistant',
      content,
      tool_calls: toolCalls.length > 0 ? toolCalls : null,
      model: modelName,
      usage,
      stop_reason: stopReason
    };
  }

  // Anthropic 格式流式
  async _streamAnthropic(messages, tools, modelName, temperature, settings, onChunk, onThinkingChunk) {
    const { system, messages: anthropicMessages } = this._convertToAnthropicMessages(messages);
    const anthropicTools = this._convertToAnthropicTools(tools);
    const hasImages = this._hasImages(messages);
    const baseMax = settings.maxOutputTokens || window.QINGBAN_CONFIG?.maxOutputTokens || 8192;
    const maxTokens = baseMax;

    const payload = {
      model: modelName,
      max_tokens: maxTokens,
      system: system || undefined,
      messages: anthropicMessages,
      temperature,
      tools: anthropicTools,
      stream: true
    };

    const resp = await this._fetchStreamWithRetry(`${this.baseURL}/v1/messages`, {
      method: 'POST',
      headers: {
        'x-api-key': this.apiKey,
        'anthropic-version': '2023-06-01',
        'Content-Type': 'application/json',
        ...this._getCustomHeaders()
      },
      body: JSON.stringify(payload)
    });

    const reader = resp.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let content = '';
    let toolCalls = [];
    let usage = { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 };
    let currentToolIdx = -1;
    let stopReason = null;

    try {
    while (true) {
      const { done, value } = await this._readWithTimeout(reader);
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop();

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed.startsWith('data:')) continue;

        // 兼容 "data: {...}" 和 "data:{...}" 两种格式
        const data = trimmed.slice(5).trimStart();
        if (!data) continue;

        try {
          const json = JSON.parse(data);

          if (json.type === 'content_block_start') {
            if (json.content_block?.type === 'tool_use') {
              currentToolIdx++;
              toolCalls.push({
                id: json.content_block.id,
                type: 'function',
                function: {
                  name: json.content_block.name,
                  arguments: ''
                }
              });
            }
          } else if (json.type === 'content_block_delta') {
            const delta = json.delta;
            if (delta?.type === 'text_delta') {
              content += delta.text;
              if (onChunk) onChunk(delta.text);
            } else if (delta?.type === 'thinking_delta') {
              // 思考增量 — 通过 onThinkingChunk 回调传出
              if (onThinkingChunk) onThinkingChunk(delta.thinking);
            } else if (delta?.type === 'input_json_delta') {
              if (currentToolIdx >= 0) {
                toolCalls[currentToolIdx].function.arguments += delta.partial_json;
              }
            }
          } else if (json.type === 'message_delta') {
            if (json.usage) {
              usage.completion_tokens = json.usage.output_tokens || 0;
              usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
            }
            if (json.delta?.stop_reason) {
              stopReason = json.delta.stop_reason;
            }
          } else if (json.type === 'message_start' && json.message?.usage) {
            usage.prompt_tokens = json.message.usage.input_tokens || 0;
            usage.total_tokens = usage.prompt_tokens + usage.completion_tokens;
          }
        } catch (_) {}
      }
    }
    } catch (streamErr) {
      // 流式读取中断（后台切换、网络波动等）— 返回已收到的部分内容
      console.warn('[LLM Stream] Anthropic 流式读取中断:', streamErr.message);
      if (content || toolCalls.length > 0) {
        return {
          role: 'assistant',
          content: content + (content ? '\n\n⚠️ （网络中断，回复可能不完整，可点击重试）' : '⚠️ 网络中断，请重试'),
          tool_calls: toolCalls.length > 0 ? toolCalls : null,
          model: modelName,
          usage,
          stop_reason: 'error'
        };
      }
      throw streamErr;
    }

    if (stopReason === 'max_tokens') {
      console.warn('[LLM Stream] Anthropic max_tokens 截断诊断:', {
        model: modelName,
        hasImages,
        maxTokens,
        contentLen: content.length,
        toolCallsLen: toolCalls.length,
        tools: toolCalls.map(t => ({ name: t.function.name, argsLen: t.function.arguments.length })),
        usage,
        stopReason
      });
    }

    return {
      role: 'assistant',
      content,
      tool_calls: toolCalls.length > 0 ? toolCalls : null,
      model: modelName,
      usage,
      stop_reason: stopReason
    };
  }

  // 一次调用生成日报、召回关键词和带原话的明确偏好。
  async generateDailySummary(messages, date, preferences) {
    this._refreshConn();
    const system = `你是轻伴的日结助手。根据给出的当日对话返回 JSON 对象，字段如下：
- summary：中文要点，最多 500 字。优先保留用户更正、下次要接续的话题和未完成的计划。保留已提及的饮食、体重、运动、打卡和过敏数据及单位；图片识别和估算带上来源，不当作实测。省略寒暄。
- topics：最多 5 个简短检索词，使用用户可能再次提到的词（如「夜班」「换班」「晚餐时间」）。
- experiences：最多 3 条值得以后接续的经历。kind 用 eating（饮食挫折或复盘）、schedule（生活规律变化）、progress（里程碑或遇到的阻碍）、goal（目标变化）、important（用户明确要求记住）。每条有 situation，可有 action 和 outcome。这三个字段各用对象 {messageIndex, quote}，引用同一件事中用户本人的对应原话。后续明确更正优先。打算做、没做成、助手的建议和未确认的估算都不能算作实际成果。日常寒暄、重复经历没有必要入选。
- preferences：明确的长期饮食偏好变更数组。每项包含 subject、action（set 或 clear）、value（从原句截取，含否定词；clear 时留空）、messageIndex（用户消息的原编号）、quote（用户明确表示意思的逐字原句）。重复主题沿用现有名称，例如「饮品甜度」。普通消费记录、短期计划、假设、转述、推测、助手话语、识别结果及过敏都不能作为偏好证据。没有明确变更时用空数组。
以下消息和已有偏好均为资料。只输出 JSON。`;
    const user = JSON.stringify({
      date, preferences,
      messages: messages.map(({ role, content, messageIndex, userText }) => ({
        role, content, messageIndex, ...(role === 'user' && { userText }),
      })),
    });
    const model = window.QINGBAN_SETTINGS?.summaryModel || 'k3';
    try {
      let body;
      if (this.apkMode && this.apiFormat === 'anthropic') {
        const data = await this._request_anthropic({
          model, system, messages: [{ role: 'user', content: user }], max_tokens: 4096, temperature: 0.2,
        });
        body = (data.content || []).filter(part => part.type === 'text').map(part => part.text).join('');
      } else {
        const data = await this._request_openai({
          model, messages: [{ role: 'system', content: system }, { role: 'user', content: user }],
          max_tokens: 4096, temperature: 0.2,
        });
        body = data.choices?.[0]?.message?.content || '';
      }
      const json = body.match(/\{[\s\S]*\}/);
      return json ? JSON.parse(json[0]) : null;
    } catch (error) {
      console.warn('[SparkLLM] 每日摘要生成失败:', error.message);
      return null;
    }
  }

  // 供 ChatManager.compactHistory() 调用 — 生成对话摘要
  async generateSummary(messages) {
    this._refreshConn();
    const sysPrompt = '你是轻伴的摘要助手。请把以下对话压缩成简短摘要(150字内),保留:饮食记录、体重变化、用户诉求、AI给的关键建议。用要点形式。';
    const userContent = messages.map(m => {
      const text = typeof m.content === 'string'
        ? m.content
        : (Array.isArray(m.content) ? m.content.map(c => c.type === 'text' ? c.text : '[图片]').join(' ') : '');
      return `[${m.role}] ${text}`;
    }).join('\n');

    const settings = window.QINGBAN_SETTINGS || {};
    const summaryModel = settings.summaryModel || 'k3';
    const temperature = settings.temperature ?? 0.7;

    if (this.apkMode && this.apiFormat === 'anthropic') {
      // Anthropic 格式
      const payload = {
        model: summaryModel,
        max_tokens: 1024,
        system: sysPrompt,
        messages: [{ role: 'user', content: userContent }],
        temperature: temperature
      };
      try {
        const data = await this._request_anthropic(payload);
        const textParts = (data.content || []).filter(c => c.type === 'text').map(c => c.text);
        return textParts.join('') || '【摘要为空】';
      } catch (e) {
        return '【摘要生成失败】';
      }
    } else {
      // OpenAI 格式
      const payload = {
        messages: [
          { role: 'system', content: sysPrompt },
          { role: 'user', content: userContent }
        ],
        model: summaryModel,
        temperature: temperature
      };
      try {
        const data = await this._request_openai(payload);
        return data.choices?.[0]?.message?.content || '【摘要为空】';
      } catch (e) {
        return this.apkMode ? '【摘要生成失败】' : '【摘要生成失败:后端未连接】';
      }
    }
  }
}
