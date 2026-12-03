const RULES = {
  eating: /吃多(?:了|啦)?|吃撑|吃得太多|暴食|吃过量|吃超了|聚餐.{0,18}(?:内疚|担心|吃超|吃多|吃撑)|饭后.{0,12}(?:沮丧|内疚|挫败)/,
  schedule: /换班|夜班|轮班|倒班|搬(?:了)?家|出差|换(?:了)?工作|新的工作|作息(?:变化|变了|打乱)/,
  progress: /里程碑|(?:终于|第一次|成功).{0,8}(?:做到|达标|完成)|(?:坚持|连续)(?:了)?[一二两三四五六七八九十百\d]+[天周个月年次]|又没坚持|又没做到|坚持不下去|想放弃了/,
  goal: /(?:我的|减重|运动|新|长期)目标|(?:计划|想要|打算).{0,16}(?:坚持|每周|每月|连续)|目标.{0,16}(?:改|调整|达成)/,
};
const MARKED = /^(?:(?:请|麻烦|这件事|这个)?(?:帮我|你要)?(?:记住|记下来|记一下|别忘了)|这对我很重要)|[，。！]\s*(?:这对我很重要|请记住)/;
const MEAL_RECOVERY = /(?:回到|回归|恢复|回了).{0,16}(?:节奏|规律|安排|正轨)|(?:照常|规律|正常|按原计划).{0,8}(?:吃饭|吃三餐|饮食|吃了)|没再.{0,9}(?:担心|内疚|纠结)/;
const AFTERWARD = /后来|之后|随后|隔天|第二天|那次|从那以后|吃多后|聚餐后/;
const TENTATIVE = /打算|准备|希望|想要|还没|没有|没能|未能|也许|如果|要不要|[？?]/;
const THIRD_PARTY = /(?:朋友|家人|同事|别人|他|她)(?:说|告诉我|提过)/;
const EATING_CORRECTION = /(?:更正|说错了|其实|刚才算错).{0,12}(?:没(?:有)?|并未|不算).{0,4}(?:吃多|吃撑|暴食|过量)/;
const QUESTION_END = /(?:[？?]|怎么办|怎么做|怎么安排|怎么样|可以吗|会怎样|吗)[。！!]*$/;
const BODY_AREAS = {
  leg: { user: /腿|大腿|小腿|臀|股四头|腘绳/, training: /练腿|腿部|下肢|大腿|小腿|股四头|腘绳|臀部|臀桥|臀推|深蹲|硬拉|箭步蹲|弓步蹲|腿举|提踵/ },
  arm: { user: /胳膊|手臂|肱二头|肱三头/, training: /手臂|二头|三头|前臂|弯举|臂屈伸/ },
  back: { user: /背|肩胛/, training: /练背|背部|下背|背阔肌|划船|下拉|引体向上/ },
  chest: { user: /胸|胸肌/, training: /练胸|胸部|卧推|飞鸟|俯卧撑/ },
};

const ALLOWED_KINDS = new Set([...Object.keys(RULES), 'important']);
const MAX_QUOTE = 120;
const MAX_DAILY_EXPERIENCES = 3;

function evidenceText(text) {
  return typeof text === 'string' ? text.trim().replace(/\s+/g, ' ') : '';
}

function splitStatements(text) {
  return text.split(/(?<=[。！？!?；;])|\n/).map(evidenceText).filter(Boolean);
}

function experienceKinds(text) {
  return Object.entries(RULES).filter(([, pattern]) => pattern.test(text)).map(([kind]) => kind);
}

export function activeRecallQuery(text) {
  if (!text || text.startsWith('[体脂秤同步]')) return { kinds: [], area: null };
  const statements = splitStatements(text.split('\n[图片识别]')[0]).filter(line =>
    !/^(?:请问|如果|假设|科普|帮别人|别人|朋友|有人|他|她|怎么练)/.test(line));
  const kinds = [...new Set(statements.flatMap(experienceKinds))];
  const symptom = statements.find(line => /酸痛|酸胀|酸疼|酸了|还酸|有点酸|很酸|好酸|这么酸|发酸|肌肉酸|(?:腿|臀|手臂|胳膊|背|胸)酸/.test(line));
  const area = symptom ? Object.keys(BODY_AREAS).find(key => BODY_AREAS[key].user.test(symptom)) || null : null;
  return { kinds, area };
}

function pickUserEvidence(reference, users) {
  const original = users.get(reference?.messageIndex);
  const quote = evidenceText(reference?.quote);
  if (!original || !quote || quote.length > MAX_QUOTE) return '';
  const sentence = splitStatements(original).find(line => line.includes(quote));
  return sentence && !THIRD_PARTY.test(sentence) && !QUESTION_END.test(sentence) ? quote : '';
}

function rank(entry) {
  return (entry.marked ? 8 : 0) + (entry.outcome ? 4 : 0) + (entry.action ? 2 : 0);
}

export function sameExperience(a, b) {
  const normalize = text => text.normalize('NFKC').replace(/[\s\p{P}]/gu, '');
  const left = normalize(a);
  const right = normalize(b);
  return left === right || (Math.min(left.length, right.length) >= 8 && (left.includes(right) || right.includes(left)));
}

function dedupeExperiences(entries) {
  const kept = [];
  for (const entry of entries.sort((a, b) => rank(b) - rank(a))) {
    if (!kept.some(item => sameExperience(item.situation, entry.situation))) kept.push(entry);
  }
  return kept;
}

// 老版全文与模型不可用时也能从用户原话提取情境。助手建议与图片识别不作用户证据。
function fromUserStatements(statements) {
  const entries = [];
  for (let index = 0; index < statements.length; index++) {
    const situation = statements[index];
    if (situation.length > MAX_QUOTE || THIRD_PARTY.test(situation) || QUESTION_END.test(situation) ||
        /^(?:如果|假设|请问|帮别人)|(?:没(?:有)?|并未|不算).{0,4}(?:吃多|吃撑|暴食)/.test(situation)) continue;
    const marked = MARKED.test(situation);
    const kinds = experienceKinds(situation);
    if (kinds.includes('eating') && statements.slice(index, index + 4).some(line => EATING_CORRECTION.test(line))) continue;
    if (!marked && !kinds.length) continue;
    if (marked && !kinds.length) kinds.push('important');
    const outcome = kinds.includes('eating')
      ? statements.slice(index + 1, index + 4).find(line => line.length <= MAX_QUOTE
        && !THIRD_PARTY.test(line) && AFTERWARD.test(line) && MEAL_RECOVERY.test(line) && !TENTATIVE.test(line))
      : '';
    entries.push({ kinds, situation, marked, ...(outcome && outcome !== situation && { outcome }) });
  }
  return entries;
}

export function collectDailyExperiences(messages, candidates) {
  const users = new Map(messages.filter(message => message.role === 'user' && message.userText)
    .map(message => [message.messageIndex, message.userText]));
  const entries = fromUserStatements([...users.values()].flatMap(splitStatements));
  for (const candidate of Array.isArray(candidates) ? candidates : []) {
    const situation = pickUserEvidence(candidate?.situation, users);
    const guess = candidate?.kind;
    const marked = MARKED.test(situation);
    if (!situation || !ALLOWED_KINDS.has(guess)) continue;
    const kinds = experienceKinds(situation);
    if (!kinds.includes(guess) && !marked) continue;
    if (guess === 'eating' && [...users].some(([index, text]) =>
      index >= candidate.situation.messageIndex && index <= candidate.situation.messageIndex + 6 && EATING_CORRECTION.test(text))) continue;
    if (marked && !kinds.length) kinds.push('important');
    const action = candidate.action?.messageIndex >= candidate.situation.messageIndex
      && candidate.action.messageIndex <= candidate.situation.messageIndex + 8
      && pickUserEvidence(candidate.action, users);
    const outcome = candidate.outcome?.messageIndex >= (action ? candidate.action.messageIndex : candidate.situation.messageIndex)
      && candidate.outcome.messageIndex <= candidate.situation.messageIndex + 8
      && pickUserEvidence(candidate.outcome, users);
    entries.push({
      kinds, situation, marked,
      ...(action && action !== situation && !TENTATIVE.test(action) && { action }),
      ...(outcome && outcome !== situation && outcome !== action && !TENTATIVE.test(outcome) && { outcome }),
    });
  }
  return dedupeExperiences(entries).slice(0, MAX_DAILY_EXPERIENCES);
}

function readStoredExperiences(content) {
  const frontmatter = content.match(/^---\r?\n([\s\S]*?)\r?\n---/)?.[1] || '';
  const json = frontmatter.match(/^experiences:[ \t]*(.+)$/m)?.[1];
  if (!json) return null;
  try {
    const entries = JSON.parse(json);
    if (!Array.isArray(entries)) return null;
    return entries.slice(0, MAX_DAILY_EXPERIENCES).filter(entry => entry && Array.isArray(entry.kinds)
      && typeof entry.situation === 'string' && entry.situation.length > 0 && entry.situation.length <= MAX_QUOTE);
  } catch (_) {
    return null;
  }
}

function fromChat(content) {
  const stored = readStoredExperiences(content);
  if (stored) return stored;
  const userStatements = [...content.matchAll(/^## 用户[ \t]*\r?\n([\s\S]*?)(?=^## |(?![\s\S]))/gm)]
    .flatMap(match => splitStatements(match[1]))
    .filter(line => !line.startsWith('[图片识别]') && !line.startsWith('[体脂秤同步]'));
  if (userStatements.length) return dedupeExperiences(fromUserStatements(userStatements));
  if (/^## (?:用户|轻伴)[ \t]*\r?$/m.test(content)) return [];
  // 较早的精简日报可能只有转述。可用于查找线索，引用时保留摘要来源。
  return splitStatements(content).flatMap(line => {
    const text = line.replace(/^[-*·]\s*/, '');
    const kinds = experienceKinds(text);
    if (!/^用户(?:说|提到|表示|反馈|报告)/.test(text) || !kinds.length || text.length > MAX_QUOTE) return [];
    return [{ kinds, situation: text, summary: true }];
  });
}

function fromDiet(content) {
  return content.split(/^## /m).slice(1).flatMap(section => {
    const [title, ...lines] = section.trim().split('\n');
    const statements = splitStatements(lines.join('\n'));
    const relevant = [title, ...statements].filter(line => experienceKinds(line).includes('eating'));
    if (!relevant.length) return [];
    const situation = evidenceText([title, ...relevant.filter(line => line !== title)].slice(0, 2).join(' · '));
    return situation.length <= MAX_QUOTE ? [{ kinds: ['eating'], situation, record: true }] : [];
  });
}

function supportedEntries(path, content) {
  if (/^(archive\/)?chat\//.test(path)) return fromChat(content);
  return /^(archive\/)?diet\//.test(path) ? fromDiet(content) : [];
}

export function memoryIndexSummary(path, content, summary) {
  const kinds = [...new Set(supportedEntries(path, content).flatMap(entry => entry.kinds))]
    .filter(kind => ALLOWED_KINDS.has(kind));
  return kinds.length ? summary + ' [经历:' + kinds.join(',') + ']' : summary;
}

export function relatedExperience(path, content, kinds) {
  const entry = supportedEntries(path, content)
    .find(item => item.kinds.some(kind => kinds.includes(kind)));
  if (!entry) return null;
  const date = path.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  const lines = [date + ' · 相关旧经历',
    (entry.record ? '饮食记录原文：' : entry.summary ? '旧日报记载：' : '当时用户说：') + entry.situation];
  if (typeof entry.outcome === 'string' && entry.outcome.length <= MAX_QUOTE) lines.push('后来用户说：' + entry.outcome);
  if (typeof entry.action === 'string' && entry.action.length <= MAX_QUOTE) lines.push('用户提到的行动：' + entry.action);
  return { path, date, content: lines.join('\n'), experience: true, excerpt: true,
    score: rank(entry) + (entry.summary || entry.record ? 0 : 2), key: entry.situation };
}

export function relatedTraining(path, content, area) {
  const pattern = BODY_AREAS[area]?.training;
  if (!pattern) return null;
  const sections = content.split(/^## /m).slice(1);
  const matches = sections.length
    ? sections.map(section => {
      const [title, ...details] = section.trim().split('\n');
      if (/^当日汇总/.test(title)) return '';
      const actions = details.filter(line => /^- 动作[：:]/.test(line) && pattern.test(line));
      const labels = details.filter(line => /^- (类型|备注)[：:]/.test(line));
      if (!actions.length && !pattern.test([title, ...labels].join(' '))) return '';
      const duration = details.find(line => /^- 时长[：:] \d/.test(line));
      const actionExcerpts = actions.slice(0, 3).map(line => line.split(' · ').slice(0, 2).join(' · '));
      return evidenceText([title, duration, ...actionExcerpts].filter(Boolean).join(' · '));
    }).filter(Boolean)
    : splitStatements(content).filter(line => pattern.test(line));
  if (!matches.length) return null;
  const date = path.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  return { path, date, content: date + ' · 可能相关的训练记录\n' + matches.slice(0, 2).join('\n'),
    experience: true, excerpt: true, score: 3, key: date + matches.join('|') };
}
