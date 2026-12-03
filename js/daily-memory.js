export const PREFERENCES_PATH = 'rules/preferences.md';

const preferenceHeading = '## 用户确认的长期偏好';
const cleared = '已撤回';

export function messageText(message) {
  if (typeof message?.content === 'string') return message.content;
  if (!Array.isArray(message?.content)) return '';
  return message.content.filter(part => part.type === 'text').map(part => part.text).join('\n');
}

export function dailyMessages(history) {
  return history.flatMap((message, messageIndex) => {
    if (!['user', 'assistant'].includes(message.role)) return [];
    const userText = messageText(message);
    const recognition = message._recognition;
    const text = recognition ? [userText, '[图片识别] ' + recognition].filter(Boolean).join('\n') : userText;
    return [{
      role: message.role,
      content: text || (message._hasPhoto || message._displayPhotos?.length || Array.isArray(message.content) ? '[图片]' : ''),
      userText: message.role === 'user' && !message._systemGenerated && !userText.startsWith('[体脂秤同步]') ? userText : '',
      messageIndex,
    }];
  });
}

export async function snapshotSignature(messages) {
  const bytes = new TextEncoder().encode(JSON.stringify(messages));
  if (globalThis.crypto?.subtle) {
    const hash = await globalThis.crypto.subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
  }
  // 未开启安全上下文的本地 Web 仍可比较草稿内容。
  let hash = 14695981039346656037n;
  for (const byte of bytes) hash = BigInt.asUintN(64, (hash ^ BigInt(byte)) * 1099511628211n);
  return hash.toString(16);
}

function oneLine(value, limit) {
  return typeof value === 'string' ? value.trim().replace(/\s+/g, ' ').slice(0, limit) : '';
}

export function validatePreference(change, source) {
  if (!source || !Number.isInteger(source.messageIndex) || !/^\d{4}-\d{2}-\d{2}$/.test(source.date)) return null;
  const subject = oneLine(change?.subject, 40).replace(/[:：|]/g, '').trim();
  const quote = typeof change?.quote === 'string' ? change.quote.trim() : '';
  const value = oneLine(change?.value, 100);
  const action = change?.action;
  if (!subject || !quote || quote.length > 240 || !source.userText?.includes(quote)) return null;
  if (action === 'clear') {
    if (!/撤回|忘掉|忘记|取消|不用记|不要记|不再要求|删除|改回|不算数/.test(quote)) return null;
  } else if (action === 'set') {
    if (!value || !oneLine(quote, 240).includes(value)
        || !/喜欢|爱吃|爱喝|偏好|偏爱|口味|以后|长期|更喜欢|改成|优先|不吃|不喝|不加|我只吃|我只喝|别推荐|不接受/.test(quote)) return null;
    if (/也许|可能会|如果|假设|别人|他说|她说|今天想|明天想|这次想|过敏|医嘱/.test(quote)) return null;
    if (/不吃|不喝|不加|不喜欢|别推荐|不要/.test(quote) && !/不|别|无|免/.test(value)) return null;
  } else {
    return null;
  }
  // 对引用选段也检查所在句，避免把“朋友说他喜欢辣”当作本人偏好。
  const quoteIndex = source.userText.indexOf(quote);
  const sentencePrefix = source.userText.slice(0, quoteIndex).split(/[。！？!?；;\n]/).at(-1);
  const afterQuote = source.userText.slice(quoteIndex + quote.length).trimStart();
  const sentenceSuffix = afterQuote.split(/[。！？!?；;\n]/)[0];
  if (/他说|她说|朋友说|家人说|同事说|据说|如果|假设/.test(sentencePrefix)
      || /^[？?]|^[吗么][？?]/.test(afterQuote) || /[？?]\s*$/.test(quote)
      || (action === 'set' && /过敏|医嘱/.test(sentencePrefix + sentenceSuffix))) return null;
  return { subject, value: action === 'clear' ? cleared : value, date: source.date, messageIndex: source.messageIndex };
}

function preferenceKey(subject) {
  return subject.normalize('NFKC').toLowerCase().replace(/[\s\p{P}]/gu, '');
}

export function mergePreferences(content, changes) {
  if (!changes.length) return content;
  const lines = (content || '# 饮食偏好').trimEnd().split('\n');
  let heading = lines.indexOf(preferenceHeading);
  if (heading < 0) {
    lines.push('', preferenceHeading);
    heading = lines.length - 1;
  }
  const end = lines.findIndex((line, index) => index > heading && /^#{1,2}\s/.test(line));
  const section = lines.slice(heading + 1, end < 0 ? undefined : end);
  for (const entry of changes) {
    const index = section.findIndex(line => {
      const old = line.match(/^- (.+?)：.+（来源 (\d{4}-\d{2}-\d{2}) #(\d+)）$/);
      return old && preferenceKey(old[1]) === preferenceKey(entry.subject);
    });
    const row = '- ' + entry.subject + '：' + entry.value + '（来源 ' + entry.date + ' #' + entry.messageIndex + '）';
    if (index < 0) {
      section.push(row);
      continue;
    }
    const source = section[index].match(/（来源 (\d{4}-\d{2}-\d{2}) #(\d+)）$/);
    if (entry.date > source[1] || (entry.date === source[1] && entry.messageIndex > Number(source[2]))) {
      section[index] = row;
    }
  }
  lines.splice(heading + 1, (end < 0 ? lines.length : end) - heading - 1, ...section);
  return lines.join('\n') + '\n';
}

export function dailyIndexSummary(content) {
  const metadata = content.match(/^---\n([\s\S]*?)\n---/)?.[1] || '';
  const topics = metadata.match(/^topics:[ \t]*(.+)$/m)?.[1]?.trim();
  const body = content.slice(metadata ? metadata.length + 8 : 0);
  const firstText = body.split('\n').find(line => line.trim() && !/^#|^---/.test(line));
  return oneLine(topics || firstText?.replace(/^[-*]\s*/, '') || '对话摘要', 80);
}

export function upsertDailyIndex(content, path, summary) {
  const lines = (content || '# 轻伴文件索引').trimEnd().split('\n')
    .filter(line => !line.startsWith('- ' + path + ' —'));
  const head = lines.findIndex(line => /^## 对话摘要(?:[（(]|$)/.test(line));
  const row = '- ' + path + ' — ' + summary;
  if (head < 0) lines.push('', '## 对话摘要', row);
  else lines.splice(head + 1, 0, row);
  return lines.join('\n') + '\n';
}
