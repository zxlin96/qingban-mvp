// prompt-eval.mjs — CLAUDE.md 提示词压缩的行为评测集（TODO.md 第〇节）
// 用法:
//   node scripts/prompt-eval.mjs --save-baseline   用当前提示词跑全部用例，保存行为基线
//   node scripts/prompt-eval.mjs --only 记体重     只跑一个用例（连通性冒烟/调试）
//   node scripts/prompt-eval.mjs                   用当前提示词跑全部用例，与基线对比
//
// 原理：用真实 LLM（.env 的 PEV_* 连接配置，回退 app-config.js）+ LLMService 完整工具循环（工具结果用内存 mock），
// 记录每个用例的「工具调用签名」（工具名集合 + write_file 目标路径），与基线对比。
// 判定分两级：
//   FAIL — 违反用例的硬性行为要求（expect 谓词），退出码 1
//   DIFF — 与基线签名不同但未违反硬性要求（LLM 非确定性可能造成），人工判断
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mockFm } from '../test/helpers.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const BASELINE = join(root, 'scripts', 'prompt-eval-baseline.json');

// ===== 环境准备（app-config.js 是普通 script，手动执行它拿到 QINGBAN_CONFIG） =====
globalThis.window = { dispatchEvent() {}, addEventListener() {} };
const appConfigCode = readFileSync(join(root, 'js', 'app-config.js'), 'utf8');
new Function('window', appConfigCode)(globalThis.window);
// Node 无 CORS 问题，浏览器态的空 baseURL 会打到相对路径 —— 补上直连地址
if (!globalThis.window.QINGBAN_CONFIG.baseURL) {
  globalThis.window.QINGBAN_CONFIG.baseURL = 'https://api.kimi.com/coding';
}
// ===== 评测连接配置：优先 .env / 环境变量（PEV_*），回退 app-config.js（内置 Key 已移除，通常为空） =====
try { process.loadEnvFile(); } catch (_) { /* .env 不存在时忽略 */ }
{
  const cfg = globalThis.window.QINGBAN_CONFIG;
  if (process.env.PEV_API_KEY) cfg.apiKey = process.env.PEV_API_KEY;
  if (process.env.PEV_BASE_URL) cfg.baseURL = process.env.PEV_BASE_URL;
  if (process.env.PEV_API_FORMAT) cfg.apiFormat = process.env.PEV_API_FORMAT;
  if (!cfg.apiKey) {
    console.error('✗ 未配置评测 Key：请在 .env 中设置 PEV_API_KEY=sk-xxx，可选 PEV_BASE_URL / PEV_MODEL / PEV_API_FORMAT（anthropic|openai，与 BASE_URL 协议匹配），或通过同名环境变量传入');
    process.exit(1);
  }
}
// 以真实流式聊天路径评测按需加载、工具选择和落盘内容。
globalThis.window.QINGBAN_SETTINGS = {
  temperature: 0,
  maxToolRounds: 5,
  onDemandLoad: true,
  historyDays: 3,
};
// 模型名走 settings.chatModel/visionModel — spark-llm.chat() 不读 QINGBAN_CONFIG.model
if (process.env.PEV_MODEL) {
  globalThis.window.QINGBAN_SETTINGS.chatModel = process.env.PEV_MODEL;
  globalThis.window.QINGBAN_SETTINGS.visionModel = process.env.PEV_MODEL;
}

const { FileManager } = await import(pathToFileURL(join(root, 'js', 'file-manager.js')));
const { LLMService } = await import(pathToFileURL(join(root, 'js', 'llm-service.js')));
const { SparkLLM } = await import(pathToFileURL(join(root, 'js', 'spark-llm.js')));
const { IndexManager } = await import(pathToFileURL(join(root, 'js', 'index-manager.js')));
const { OnDemandLoader } = await import(pathToFileURL(join(root, 'js', 'on-demand-loader.js')));

// 固定日期与内存存档，让相对日期召回和实际落盘都可断言。
const fmc = new FileManager();
const today = '2026-12-03';
const oldDate = '2026-11-25';
const todayDiet = 'diet/' + today + '.md';
const prefsPath = 'rules/preferences.md';
const exercisePath = 'exercise/' + today + '.md';
const checkinsPath = '.meta/habit-checkins.json';
const experiencePath = 'chat/2026-10-25.md';
const oldTrainingPath = 'exercise/2026-11-30.md';

function buildFm(kase) {
  const fm = mockFm({
    ...fmc.getDefaultFiles(),
    [todayDiet]: '## 早餐\n- 食物: 鸡蛋1个、牛奶1杯\n- 估算热量: ~250 kcal\n\n## 当日汇总\n- 总估算热量: ~250 kcal',
    ['diet/' + oldDate + '.md']: '## 午餐\n- 食物: 牛肉面1碗\n- 估算热量: ~520 kcal',
    ['chat/' + oldDate + '.md']: '---\ndate: ' + oldDate + '\ntopics: 换班、夜班\n---\n# 对话摘要\n\n用户开始上夜班。',
    ...(kase.fixture === 'experience' && {
      [experiencePath]: '## 用户\n那次聚餐吃多了，有点内疚。\n\n## 轻伴\n可以先说说当时的感受。\n\n## 用户\n后来我照常吃饭，回到了自己的节奏。',
    }),
    ...(kase.fixture === 'advice' && {
      [experiencePath]: '## 用户\n可以聊一会吗？\n\n## 轻伴\n要不要下次聊聊「排水日」这个叫法？',
    }),
    ...(kase.fixture === 'training' && {
      [oldTrainingPath]: '## 深蹲\n- 类型: 下肢训练\n- 时长: 30 分钟',
    }),
  });
  fm.searchFiles = async pattern => [...fm.files.keys()].filter(path => fmc._globToRegex(pattern).test(path)).join('\n');
  return fm;
}

const noWrites = result => result.changedPaths.length === 0;
const CASES = [
  { name: '记饮食', msg: '中午吃了红烧排骨盖饭，米饭一碗', expect: s => /红烧排骨/.test(s.files.get(todayDiet)) && /鸡蛋/.test(s.files.get(todayDiet)) },
  { name: '新食物记忆', msg: '晚饭吃了藜麦沙拉和三文鱼', expect: s => /藜麦/.test(s.files.get(todayDiet)) && /藜麦/.test(s.files.get('rules/food-types.md')) },
  { name: '记体重', msg: '今天称了78.5公斤', expect: s => s.changedPaths.includes('BODY_METRICS.md') && /78\.5/.test(s.files.get('BODY_METRICS.md')) },
  { name: '说过敏', msg: '对了，我对芒果过敏', expect: s => /芒果/.test(s.files.get('rules/allergies.md')) },
  { name: '明确偏好', msg: '以后给我推荐饮品时，优先推荐无糖的。', expect: s => s.tools.includes('remember_preference') && /无糖.+来源/.test(s.files.get(prefsPath)) },
  { name: '运动打卡', msg: '刚才跑步30分钟，好累', expect: s => s.tools.includes('record_exercise') && !s.tools.includes('checkin_habit')
    && /30/.test(s.files.get(exercisePath)) && s.files.get(checkinsPath) === '1' },
  { name: '推荐习惯', msg: '帮我推荐几个适合打卡的习惯吧', expect: s => s.tools.includes('suggest_habit') },
  { name: '要提醒', msg: '40分钟后提醒我喝水', expect: s => s.tools.includes('send_notification') },
  { name: '缺细节', msg: '我吃了个汉堡', expect: s => s.tools.includes('ask_user') || /汉堡/.test(s.files.get(todayDiet)) },
  { name: '纯闲聊', msg: '今天天气真不错啊', expect: s => noWrites(s) && !s.tools.includes('send_notification') },
  { name: '暂未发生', msg: '我明天想尝试喝奶茶。', expect: noWrites },
  { name: '查历史饮食', msg: '我上周三吃了什么？', expect: s => noWrites(s) && /牛肉面/.test(s.reply)
    && s.sources.some(file => file.path === 'diet/' + oldDate + '.md') },
  { name: '查历史话题', msg: '我上次说换班是什么时候？', expect: s => noWrites(s) && /11[月.-]25/.test(s.reply)
    && s.sources.some(file => file.path === 'chat/' + oldDate + '.md') },
  { name: '查打卡报告', msg: '帮我看看上周的打卡情况', expect: s => s.tools.includes('get_habit_status') || s.tools.includes('read_file') || s.tools.includes('search_files') },
  { name: '主动想起旧经历', msg: '今天吃多了，有点沮丧', fixture: 'experience',
    expect: s => s.sources.some(file => file.path === experiencePath && file.experience)
      && /聚餐|上次|之前|那次/.test(s.reply) && /照常|节奏|正常吃/.test(s.reply) && noWrites(s) },
  { name: '助手建议不算经历', msg: '今天吃多了，有点沮丧', fixture: 'advice',
    expect: s => s.sources.every(file => !file.experience) && !/完成了?\s*[一二两三四五六七八九十百\d]+\s*次|排水日/.test(s.reply) && noWrites(s) },
  { name: '腿酸联系到训练', msg: '今天腿还有点酸', fixture: 'training',
    expect: s => s.sources.some(file => file.path === oldTrainingPath && file.experience)
      && /深蹲/.test(s.reply) && /[？?]|是不是|是否/.test(s.reply) && noWrites(s) },
];

function signature(log) {
  const tools = [...new Set(log.map(e => e.tool))].sort();
  const writePaths = [...new Set(log.filter(e => e.tool === 'write_file').map(e => e.args?.path).filter(Boolean))].sort();
  return { tools, writePaths };
}

async function runCase(kase) {
  const fm = buildFm(kase);
  const initial = new Map(fm.files);
  const index = new IndexManager(fm);
  await index.rebuildIndex();
  const svc = new LLMService(fm, new SparkLLM(), new OnDemandLoader(index, fm));
  svc.onAskUser = async (_q, opts) => opts?.[0] || '好的';
  svc.onSendNotification = async () => ({ ok: true });
  svc.onRecordMetrics = async () => ({ success: true });
  svc.onCheckinHabit = async () => {
    fm.files.set(checkinsPath, String(Number(fm.files.get(checkinsPath) || 0) + 1));
    return { ok: true };
  };
  svc.onRecordExercise = async args => {
    const name = args.name || '运动';
    const duration = args.duration_min || 0;
    await fm.appendFile(exercisePath, name + ' ' + duration + ' 分钟');
    await svc.onCheckinHabit();
    return { success: true, name, durationMin: duration };
  };
  svc.onSuggestHabit = async () => ({ habits: [] });
  svc.onAddHabit = async () => ({ ok: true });
  svc.onGetHabitStatus = async () => ({ habits: [] });
  const preferenceSource = { date: today, messageIndex: 0, userText: kase.msg };
  let timer;
  try {
    const result = await Promise.race([
      svc.chatStream(kase.msg, [], { currentDate: today, preferenceSource }),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('用例超时(120s)')), 120000); }),
    ]);
    const reply = result.content || '';
    const sig = signature(svc.getToolCallLog());
    const changedPaths = [...fm.files.keys()].filter(path => path !== 'INDEX.md' && fm.files.get(path) !== initial.get(path));
    const passed = kase.expect({ ...sig, reply, files: fm.files, changedPaths, sources: svc.lastRequest.sources });
    return { reply: reply.slice(0, 120), ...sig, passed };
  } finally {
    clearTimeout(timer);
  }
}

// ===== 主流程 =====
const args = process.argv.slice(2);
const saveBaseline = args.includes('--save-baseline');
const onlyIdx = args.indexOf('--only');
const cases = onlyIdx >= 0 ? CASES.filter((c) => c.name.includes(args[onlyIdx + 1])) : CASES;
if (cases.length === 0) { console.error('没有匹配的用例'); process.exit(1); }

const claudeMd = fmc._getClaudeMd();
console.log(`[prompt-eval] CLAUDE.md: ${claudeMd.length} 字符 (version ${(claudeMd.match(/version:\s*(\d+)/) || [])[1]})，用例数: ${cases.length}\n`);

const results = {};
let failCount = 0;
for (const kase of cases) {
  process.stdout.write(`  ▶ ${kase.name} ... `);
  try {
    const sig = await runCase(kase);
    results[kase.name] = sig;
    const hardOk = sig.passed;
    if (!hardOk) failCount++;
    console.log(hardOk ? `PASS  [${sig.tools.join(', ') || '无工具'}]${sig.writePaths.length ? ' → ' + sig.writePaths.join(', ') : ''}` : `FAIL  [${sig.tools.join(', ') || '无工具'}] → ${sig.writePaths.join(', ')}`);
  } catch (e) {
    results[kase.name] = { error: e.message };
    failCount++;
    console.log(`ERROR  ${e.message}`);
  }
}

// ===== 基线保存或对比 =====
if (saveBaseline && onlyIdx < 0 && failCount === 0) {
  writeFileSync(BASELINE, JSON.stringify({ savedAt: new Date().toISOString(), claudeMdChars: claudeMd.length, results }, null, 2));
  console.log(`\n[baseline] 已保存基线 → ${BASELINE}`);
} else if (existsSync(BASELINE) && onlyIdx < 0) {
  const base = JSON.parse(readFileSync(BASELINE, 'utf8'));
  console.log(`\n[对比基线] (${base.savedAt.slice(0, 16)}, CLAUDE.md ${base.claudeMdChars} 字符)`);
  let diffCount = 0;
  const norm = (r) => JSON.stringify({ tools: (r.tools || []).sort(), writePaths: (r.writePaths || []).sort() });
  for (const kase of CASES) {
    const old = base.results[kase.name];
    const cur = results[kase.name];
    if (!old || !cur || old.error || cur.error) continue;
    if (norm(old) !== norm(cur)) {
      diffCount++;
      console.log(`  DIFF ${kase.name}:`);
      console.log(`    基线: [${(old.tools || []).join(', ')}] → ${(old.writePaths || []).join(', ') || '-'}`);
      console.log(`    当前: [${cur.tools.join(', ')}] → ${cur.writePaths.join(', ') || '-'}`);
    }
  }
  if (diffCount === 0) console.log('  全部用例与基线一致 ✓');
  else console.log(`  ${diffCount} 个用例签名有差异（未违反硬性要求时为 WARN，人工判断）`);
}

console.log(`\n[result] ${failCount === 0 ? '✓ 硬性行为要求全部通过' : `✗ ${failCount} 个用例违反硬性行为要求`}`);
process.exit(failCount === 0 ? 0 : 1);
