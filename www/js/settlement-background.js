import { App } from './app.js';

const host = window.settlementHost;

async function runSettlement() {
  let ready = false;
  try {
    const { deadline, online } = await host.call('ready');
    if (!navigator.locks) return 'unsupported-webview';
    const app = new App();
    app._headlessSettlement = true;
    await app.fm.init();
    host.storageReady();
    ready = true;
    const prepared = await app._prepareSettlement({ background: true });
    if (!prepared) return 'waiting';
    app.chatManager.currentDate = prepared.live.date;
    app.chatManager.history = prepared.live.history;
    const model = app._settlementLlm;
    let modelAvailable = false;
    if (model.apkMode) {
      const url = model.apiFormat === 'anthropic' ? model.baseURL + '/v1/messages' : model._openaiChatUrl();
      modelAvailable = (await host.call('endpoint', { url })).allowed;
    }
    app._adoptSettlementLedger(prepared.ledger);
    await app._refreshDailyAdvice({ online, modelAvailable, deadline });
    return await app._runRolloverQueueInBackground({ source: 'android', deadline, canCallModel: online, modelAvailable });
  } catch (_) {
    return ready ? 'failed' : 'storage';
  }
}

if (host) void runSettlement().then(reason => host.finish(reason));
