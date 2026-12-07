import { moveDate } from './index-manager.js';

export const LEARNED_HABITS_PATH = 'rules/learned-habits.md';
export const HABIT_SECTIONS = [
  '饮食习惯', '常去用餐场所', '生活作息', '运动规律', '工作与生活环境', '情绪与压力', '其他观察',
];
const FRONT_MATTER = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/;
const WINDOW_DAYS = 21;

const normalize = text => text.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
const habitKey = (section, topic) => section + '/' + normalize(topic);
const keysFor = entry => [entry.id, habitKey(entry.section, entry.topic), ...(entry.aliases || [])];
const title = value => typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, 100) : '';
const validDate = date => typeof date === 'string' && /^\d{4}-\d\d-\d\d$/.test(date) && moveDate(date, 0) === date;

export function localHabitDate(now = new Date()) {
  return new Date(now.getTime() - now.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

function forgetKey(key) {
  let hash = 14695981039346656037n;
  for (const char of key) hash = BigInt.asUintN(64, (hash ^ BigInt(char.codePointAt(0))) * 1099511628211n);
  return hash.toString(16);
}

export function habitArchiveBody(content) {
  return (content || '').replace(FRONT_MATTER, '').trim();
}

export function readHabitArchive(content) {
  const stateJson = (content || '').match(FRONT_MATTER)?.[1].match(/^habitState: (.+)$/m)?.[1];
  if (stateJson) {
    try {
      const state = JSON.parse(stateJson);
      if (state.version === 1 && Array.isArray(state.entries) && Array.isArray(state.forgotten)
        && state.entries.every(entry => typeof entry?.id === 'string' && HABIT_SECTIONS.includes(entry.section)
          && typeof entry.topic === 'string' && Array.isArray(entry.evidence))) return state;
    } catch (_) { /* 仍可从可读正文恢复条目 */ }
  }

  const state = { version: 1, entries: [], forgotten: [], legacyNotes: [], processedThrough: null, settledOn: null, backlog: false };
  const byKey = new Map();
  let section = '其他观察';
  let inUpdates = false;
  const legacyBody = habitArchiveBody(content)
    .replace(/^# AI 学习到的用户习惯\s*(?:\r?\n|$)/, '')
    .replace(/^> (?:此文件由 AI 自动维护|此文件记录用户确认的习惯)[^\r\n]*(?:\r?\n> 每次对话 AI 都会加载[^\r\n]*)?/, '');
  for (const block of legacyBody.split(/\r?\n(?=#{1,6}\s|[ \t]*(?:[-*+]\s|\d+[.)、]\s*))/)) {
    const original = block.trim();
    if (!original || /^-\s*\(待学习\)$/.test(original)) continue;
    const heading = original.match(/^##\s+([^\n\r]+)$/)?.[1].trim();
    if (HABIT_SECTIONS.includes(heading)) {
      section = heading;
      inUpdates = false;
      continue;
    }
    if (heading === '更新日志') {
      inUpdates = true;
      continue;
    }
    if (/^-\s*初始创建$/.test(original)) continue;
    if (inUpdates) {
      state.legacyNotes.push(original);
      continue;
    }
    const topic = original.replace(/^(?:[-*+]\s+|\d+[.)、]\s*)/, '').trim();
    const id = habitKey(section, title(topic));
    if (!byKey.has(id)) {
      const entry = { id, section, topic, legacy: true, evidence: [] };
      byKey.set(id, entry);
      state.entries.push(entry);
    } else if (byKey.get(id).topic !== topic) {
      byKey.get(id).topic += '\n' + original;
    }
  }
  return state;
}

export function habitStatus(entry, date = localHabitDate()) {
  if (entry.stopped) return '已停止';
  if (entry.confirmed && entry.userDate <= date) return '已确认';
  if (entry.legacy && !entry.evidence.length) return '待核实';
  const lastSeen = entry.evidence.findLast(item => item.date <= date)?.date;
  if (lastSeen && lastSeen < moveDate(date, -WINDOW_DAYS)) return '近期未观察到';
  return entry.established && lastSeen ? '活跃' : '观察中';
}

export function activeHabitContext(content, date) {
  const { entries } = readHabitArchive(content);
  return entries.filter(entry => ['已确认', '活跃'].includes(habitStatus(entry, date)))
    .map(entry => `- ${entry.topic}（${entry.section}，${habitStatus(entry, date)}）`).join('\n');
}

export function renderHabitArchive(state, date) {
  const sections = HABIT_SECTIONS.map(section => {
    const rows = state.entries.filter(entry => entry.section === section).map(entry => {
      const lastSeen = entry.evidence.at(-1)?.date;
      const history = (entry.history || []).map(event => `  - ${event.date} ${event.label}：${event.topic}`);
      const evidence = entry.evidence.slice(-3).map(item => `  - ${item.date} 对话依据：${item.quote.replace(/\s+/g, ' ')}`);
      return [`- ${entry.topic}（${habitStatus(entry, date)}${lastSeen ? '，最近观察 ' + lastSeen : ''}）`, ...history, ...evidence].join('\n');
    });
    return `## ${section}\n${rows.length ? rows.join('\n') : '- (待学习)'}`;
  });
  if (state.legacyNotes?.length) sections.push('## 更新日志\n' + state.legacyNotes.join('\n'));
  return `---\nversion: 2\nhabitState: ${JSON.stringify(state)}\n---\n\n# AI 学习到的用户习惯\n\n${sections.join('\n\n')}\n`;
}

export function habitCandidates(state) {
  return state.entries.map(({ id, section, topic, aliases }) => ({ id, section, topic: title(topic), aliases }));
}

// 普通的摘要补充只能增加证据。明确更正和撤回由本人本轮原话触发。
export function mergeHabitObservations(state, observations) {
  let changed = 0;
  for (const observation of observations) {
    const { section, topic, date, quote } = observation;
    const key = habitKey(section, topic);
    let entry = state.entries.find(item => item.id === observation.id || keysFor(item).includes(key));
    if (state.forgotten.includes(forgetKey(key)) || (observation.id && !entry)) continue;
    if (entry && entry.userDate && habitKey(entry.section, entry.topic) !== key) continue;
    if (entry?.stopped || (entry?.userDate && date <= entry.userDate)
      || entry?.evidence.some(item => item.date === date)) continue;

    if (!entry) {
      entry = { id: key, section, topic, evidence: [] };
      state.entries.push(entry);
    }
    entry.evidence.push({ date, quote });
    entry.evidence.sort((a, b) => a.date.localeCompare(b.date));
    entry.established ||= entry.evidence.some((item, index) => index > 0
      && entry.evidence[index - 1].date >= moveDate(item.date, -WINDOW_DAYS));
    entry.evidence = entry.evidence.slice(-WINDOW_DAYS - 1);
    changed++;
  }
  return changed;
}

export function validateHabitChange(args, source) {
  if (!validDate(source?.date) || typeof source.userText !== 'string' || !HABIT_SECTIONS.includes(args?.section)) return null;
  const topic = title(args.topic);
  const previousTopic = title(args.previousTopic);
  const quote = typeof args.quote === 'string' ? args.quote.trim() : '';
  const index = quote && source.userText.indexOf(quote);
  if (!normalize(topic) || !quote || quote.length > 240 || index < 0) return null;
  const before = source.userText.slice(0, index).split(/[。！？!?；;\n]/).at(-1);
  const after = source.userText.slice(index + quote.length).split(/[。！？!?；;\n]/)[0];
  if (/如果|假设|可能|也许|别人|[他她]说|(?:朋友|同事|家人|教练).{0,6}说/.test(before + quote)
    || /[？?]\s*$/.test(quote) || /^[\s吗么]*[？?]/.test(source.userText.slice(index + quote.length))
    || /过敏|医嘱/.test(before + quote + after)) return null;
  const cues = {
    confirm: /每天|每周|每星期|通常|经常|一向|一直|习惯|固定|都要|改成|改为|改到|改回|换成|恢复|重新开始|从今|从现在起|以后都/,
    stop: /已经不|以后不|今后不|不再|不做了|不去了|不走了|不练了|停止|结束|取消/,
    forget: /忘掉|忘记|删掉|删除|抹掉|不要记|不用记|撤回/,
  };
  if (!Object.hasOwn(cues, args.action) || !cues[args.action].test(quote)) return null;
  const replacement = previousTopic && /改[成为到回]|换成/.test(quote);
  if (args.action === 'confirm' && !replacement && /已经不|以后不|不再|暂停|暂时|这几天|最近没|还没|打算|想试/.test(quote)) return null;
  if (args.action === 'stop' && /暂停|暂时|这几天|还没/.test(quote)) return null;
  return { action: args.action, section: args.section, topic, previousTopic, quote, date: source.date };
}

function namesHabit(state, entry, quote) {
  const text = normalize(quote);
  const name = normalize(entry.topic);
  if (name && text.includes(name)) return true;
  const suffix = name.slice(-2);
  const matching = state.entries.filter(item => item.section === entry.section && normalize(item.topic).endsWith(suffix));
  return suffix.length === 2 && text.includes(suffix) && matching.length === 1;
}

export function mergeHabitChange(state, change) {
  const { action, section, topic, previousTopic, date, quote } = change;
  const key = habitKey(section, topic);
  const targetKey = action === 'confirm' && previousTopic ? habitKey(section, previousTopic) : key;
  let entry = state.entries.find(item => habitKey(item.section, item.topic) === targetKey || item.legacy && item.id === targetKey);
  if ((previousTopic || action !== 'confirm') && !entry) return false;
  if (entry?.userDate > date) return false;
  if (action !== 'confirm' && !namesHabit(state, entry, quote)) return false;

  if (action === 'forget') {
    const keys = keysFor(entry);
    const names = keys.map(key => key.slice(key.indexOf('/') + 1)).filter(Boolean);
    state.entries = state.entries.filter(item => item !== entry);
    state.legacyNotes = state.legacyNotes?.filter(note => !names.some(name => normalize(note).includes(name))) || [];
    state.forgotten = [...new Set([...state.forgotten, ...keys.map(forgetKey)])];
    return true;
  }

  const duplicate = state.entries.find(item => item !== entry && keysFor(item).includes(key));
  if (duplicate) return false;
  if (!entry) {
    entry = { id: key, section, topic, evidence: [] };
    state.entries.push(entry);
  }
  if (entry.topic !== topic || (action === 'stop' && !entry.stopped)) {
    (entry.history ||= []).push({ date, topic: entry.topic, label: action === 'stop' ? '停止' : '改为' + topic });
  }
  if (entry.topic !== topic) {
    entry.aliases = [...new Set(keysFor(entry))];
    entry.evidence = [];
  }
  entry.topic = topic;
  entry.legacy = false;
  entry.userDate = date;
  entry.userQuote = quote;
  entry.confirmed = action === 'confirm';
  entry.stopped = action === 'stop';
  if (entry.confirmed) state.forgotten = state.forgotten.filter(hash => !keysFor(entry).map(forgetKey).includes(hash));
  return true;
}
