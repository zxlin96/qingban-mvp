// This page loads only packaged assets. Model requests use the native relay.
(() => {
  const host = window.NightlyHost;
  if (!host) return;
  const pending = new Map();
  const terminal = new Set(['error', 'cancelled', 'done']);
  let serial = 0;

  host.onmessage = message => {
    const { id, value } = JSON.parse(message.data);
    const callback = pending.get(id);
    if (callback) callback(value);
  };
  const post = data => host.postMessage(JSON.stringify(data));
  const call = (command, data = {}) => new Promise(resolve => {
    const id = 'call-' + ++serial;
    pending.set(id, value => {
      pending.delete(id);
      resolve(value);
    });
    post({ ...data, command, id });
  });
  const http = {
    request(options, callback) {
      pending.set(options.id, value => {
        if (terminal.has(value.type)) pending.delete(options.id);
        callback(value);
      });
      post({ ...options, command: 'request' });
    },
    cancel({ id }) {
      pending.delete(id);
      return call('cancel', { requestId: id });
    },
  };
  const notification = async (action, options) => {
    const result = await call('notifications', { ...options, action });
    if (result.failed) throw new Error('系统通知调度失败');
    return result;
  };
  window.capacitor = true;
  window.Capacitor = {
    isNativePlatform: () => true, getPlatform: () => 'android',
    Plugins: {
      HabitHttp: http,
      LocalNotifications: {
        checkPermissions: () => notification('permissions'),
        schedule: options => notification('schedule', options),
        cancel: options => notification('cancel', options),
      },
    },
  };
  window.settlementHost = { call, storageReady: () => post({ command: 'storage' }),
    finish: reason => post({ command: 'finish', reason }) };
  window.fetch = (url, options = {}) => new Promise((resolve, reject) => {
    const id = 'fetch-' + ++serial;
    const { signal } = options;
    signal?.throwIfAborted();
    let controller;
    let responded = false;
    const cancel = () => {
      void http.cancel({ id });
      signal?.removeEventListener('abort', abort);
    };
    const stream = new ReadableStream({ start: value => { controller = value; }, cancel });
    const abort = () => {
      cancel();
      if (responded) controller.error(signal.reason);
      else reject(signal.reason);
    };
    signal?.addEventListener('abort', abort, { once: true });
    const encoder = new TextEncoder();
    let receivedBytes = false;
    http.request({ id, url, body: options.body, headers: Object.fromEntries(new Headers(options.headers)), connectTimeout: 15000 }, event => {
      if (event.type === 'sent') options.onNativeStage?.('sent');
      else if (event.type === 'headers') {
        responded = true;
        const headers = {};
        if (event.contentType) headers['content-type'] = event.contentType;
        if (event.requestId) headers['x-request-id'] = event.requestId;
        const body = [204, 205, 304].includes(event.status) ? null : stream;
        resolve(new Response(body, { status: event.status, headers }));
      } else if (event.type === 'chunk') {
        if (!receivedBytes) options.onNativeStage?.('bytes');
        receivedBytes = true;
        controller.enqueue(encoder.encode(event.text));
      }
      else if (terminal.has(event.type)) {
        signal?.removeEventListener('abort', abort);
        if (event.type === 'done' && responded) controller.close();
        else {
          const error = new Error(event.message || '模型连接中断');
          if (responded) controller.error(error);
          else reject(error);
        }
      }
    });
  });
  window.addEventListener('error', () => window.settlementHost.finish('failed'));
  window.addEventListener('unhandledrejection', () => window.settlementHost.finish('failed'));
})();
