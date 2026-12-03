// 本地测量实际聊天路径的估算输入。只使用模拟存档，适配器不联网。
import { FileManager } from '../js/file-manager.js';
import { IndexManager, moveDate } from '../js/index-manager.js';
import { LLMService } from '../js/llm-service.js';
import { OnDemandLoader } from '../js/on-demand-loader.js';
import { installWindowStub, mockFm } from '../test/helpers.mjs';

installWindowStub({}, { historyDays: 7, onDemandTokenBudget: 2000 });
const today = '2026-12-03';
const model = { chatStream: async () => ({ content: '好的' }) };
const summaries = [];

for (const days of [0, 7, 90]) {
  const fm = mockFm(new FileManager().getDefaultFiles());
  for (let i = 0; i < days; i++) {
    const date = moveDate(today, -i);
    fm.files.set('chat/' + date + '.md', '---\ndate: ' + date + '\ntopics: 午餐、通勤\n---\n# 对话摘要\n聊了午餐。');
    fm.files.set('diet/' + date + '.md', '## 午餐\n- 食物: 牛肉面\n- 估算热量: ~520 kcal');
  }
  const index = new IndexManager(fm);
  await index.rebuildIndex();
  const service = new LLMService(fm, model, new OnDemandLoader(index, fm));
  await service.chatStream('今天天气真好', [], { currentDate: today });
  const { recalledTokens, sources, systemTokens, tools, toolSchemaChars, rounds } = service.lastRequest;
  summaries.push({ 存档天数: days, 索引条数: sources.length, 历史估算token: recalledTokens,
    系统估算token: systemTokens, 工具数量: tools.length, 工具定义字符: toolSchemaChars,
    请求估算token: rounds[0].estimatedTokens });
}

console.table(summaries);
