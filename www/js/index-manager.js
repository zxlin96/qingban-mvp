// index-manager.js
// INDEX.md 维护模块 — 200行上限管理、文件归档、L3索引路由
// 保持 INDEX.md 作为轻伴文件系统的"目录页"

import { dailyIndexSummary } from './daily-memory.js';
import { memoryIndexSummary } from './experience-memory.js';

export function parseIndex(content) {
  const rows = new Map();
  for (const line of (content || '').split('\n')) {
    const match = line.match(/^- (\S+\.md) — (.+)$/);
    if (!match) continue;
    const kinds = match[2].match(/ \[经历:([a-z,]+)\]$/);
    rows.set(match[1], {
      path: match[1],
      summary: kinds ? match[2].slice(0, kinds.index) : match[2],
      ...(kinds && { experienceKinds: kinds[1].split(',') }),
    });
  }
  return [...rows.values()];
}

function dayDate(day) {
  const date = new Date(day + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === day ? date : null;
}

export function moveDate(day, days) {
  const date = dayDate(day);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function numberOfDays(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = '零一二三四五六七八九';
  const [onesOrTens, ones] = text.replace(/两/g, '二').split('十');
  if (ones === undefined) return digits.indexOf(onesOrTens);
  return (onesOrTens ? digits.indexOf(onesOrTens) : 1) * 10 + (ones ? digits.indexOf(ones) : 0);
}

export function historyDateRange(text, today) {
  const todayDate = dayDate(today);
  if (!todayDate) return null;
  const exact = text.match(/\d{4}-\d{2}-\d{2}/)?.[0];
  if (exact && dayDate(exact)) return { start: exact, end: exact, strategy: 'exact_date' };
  const monday = moveDate(today, -((todayDate.getUTCDay() + 6) % 7));
  const weekday = text.match(/(上周|上星期|本周|这周|这星期|周|星期)([一二三四五六天日])/);
  if (weekday) {
    const index = '一二三四五六天日'.indexOf(weekday[2]);
    const date = moveDate(monday, Math.min(index, 6) - (weekday[1].startsWith('上') ? 7 : 0));
    return { start: date, end: date, strategy: 'weekday' };
  }
  const shortDay = text.match(/前天|昨天|昨日|今天|今日/)?.[0];
  if (shortDay) {
    const date = moveDate(today, shortDay === '前天' ? -2 : /昨/.test(shortDay) ? -1 : 0);
    return { start: date, end: date, strategy: 'relative_day' };
  }
  if (/上周|上星期/.test(text)) {
    return { start: moveDate(monday, -7), end: moveDate(monday, -1), strategy: 'last_week' };
  }
  if (/本周|这周|这星期/.test(text)) return { start: monday, end: today, strategy: 'this_week' };
  if (/上月|上个月|前一个月/.test(text)) {
    const end = moveDate(today.slice(0, 7) + '-01', -1);
    return { start: end.slice(0, 7) + '-01', end, strategy: 'last_month' };
  }
  const recent = text.match(/(?:最近|近|过去)\s*(\d+|[一二两三四五六七八九十]{1,3})\s*[天日]/);
  const days = recent ? Math.min(366, numberOfDays(recent[1])) : 0;
  if (days > 0) return { start: moveDate(today, 1 - days), end: today, strategy: 'recent_n_days' };
  return null;
}

export class IndexManager {
  constructor(fileManager) {
    this.fm = fileManager;
    this.maxLines = 200;
    this.archiveAfterDays = 30;
  }

  // 重建 INDEX.md（全量扫描所有文件，生成一行摘要）
  async rebuildIndex() {
    const files = await this.fm.listFiles();
    const categories = {
      injected: [],
      rules: [],
      diet: [],
      chat: [],
      exercise: [],
      insights: [],
      archive: [],
      other: []
    };

    for (const file of files) {
      if (file.path.startsWith('.meta/')) continue;
      const summary = await this._generateFileSummary(file);
      const entry = { path: file.path, summary, updatedAt: file.updatedAt };

      if (['CLAUDE.md', 'PROFILE.md', 'BODY_METRICS.md', 'INDEX.md'].includes(file.path)) {
        if (file.path !== 'INDEX.md') categories.injected.push(entry);
      } else if (file.path.startsWith('rules/')) {
        categories.rules.push(entry);
      } else if (file.path.startsWith('diet/')) {
        categories.diet.push(entry);
      } else if (file.path.startsWith('chat/')) {
        categories.chat.push(entry);
      } else if (file.path.startsWith('exercise/')) {
        categories.exercise.push(entry);
      } else if (file.path.startsWith('insights/') || file.path.startsWith('weekly/')) {
        categories.insights.push(entry);
      } else if (file.path.startsWith('archive/')) {
        categories.archive.push(entry);
      } else {
        categories.other.push(entry);
      }
    }

    // 排序：饮食和对话按日期倒序
    categories.diet.sort((a, b) => b.path.localeCompare(a.path));
    categories.chat.sort((a, b) => b.path.localeCompare(a.path));
    categories.exercise.sort((a, b) => b.path.localeCompare(a.path));
    categories.insights.sort((a, b) => b.path.localeCompare(a.path));

    let content = `# 轻伴文件索引

> 自动维护 — 上次更新: ${new Date().toISOString().substring(0, 19)}

## 固定注入（每次对话自动加载）
`;

    for (const e of categories.injected) {
      content += `- ${e.path} — ${e.summary}\n`;
    }

    content += `\n## 规则文件\n`;
    for (const e of categories.rules) {
      content += `- ${e.path} — ${e.summary}\n`;
    }

    content += `\n## 饮食记录（${categories.diet.length}）\n`;
    if (categories.diet.length === 0) {
      content += `（暂无）\n`;
    } else {
      for (const e of categories.diet) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    content += `\n## 对话摘要（${categories.chat.length}）\n`;
    if (categories.chat.length === 0) {
      content += `（暂无）\n`;
    } else {
      for (const e of categories.chat) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    content += `\n## 运动记录（${categories.exercise.length}）\n`;
    if (categories.exercise.length === 0) {
      content += `（暂无）\n`;
    } else {
      for (const e of categories.exercise) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    content += `\n## 洞察与报告（${categories.insights.length}）\n`;
    if (categories.insights.length === 0) {
      content += `（暂无）\n`;
    } else {
      for (const e of categories.insights) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    if (categories.archive.length > 0) {
      content += `\n## 归档（${categories.archive.length}）\n`;
      for (const e of categories.archive) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    if (categories.other.length > 0) {
      content += `\n## 其他\n`;
      for (const e of categories.other) {
        content += `- ${e.path} — ${e.summary}\n`;
      }
    }

    // 统计
    content += `\n---\n总计: ${files.length} 个文件 | 饮食: ${categories.diet.length} | 对话: ${categories.chat.length} | 运动: ${categories.exercise.length} | 洞察: ${categories.insights.length}`;

    await this.fm.writeFile('INDEX.md', content);

    return {
      totalFiles: files.length,
      dietCount: categories.diet.length,
      chatCount: categories.chat.length,
      exerciseCount: categories.exercise.length,
      insightsCount: categories.insights.length,
      archiveCount: categories.archive.length,
      lineCount: content.split('\n').length
    };
  }

  // 归档旧文件（超过 archiveAfterDays 天的 diet/chat 文件）
  async archiveOldFiles(currentDate) {
    const files = await this.fm.listFiles();
    const archived = [];
    const cutoffDate = new Date(currentDate);
    cutoffDate.setDate(cutoffDate.getDate() - this.archiveAfterDays);
    const cutoffStr = cutoffDate.toISOString().substring(0, 10);

    for (const file of files) {
      if (!file.path.startsWith('diet/') && !file.path.startsWith('chat/')) continue;

      const dateStr = file.path.split('/')[1]?.replace('.md', '');
      if (!dateStr) continue;

      // 日期早于 cutoff 的归档
      if (dateStr < cutoffStr) {
        const archivePath = `archive/${file.path}`;
        const content = await this.fm.readFile(file.path);

        if (content) {
          await this.fm.writeFile(archivePath, content);
          await this.fm.deleteFile(file.path);
          archived.push({ from: file.path, to: archivePath });
        }
      }
    }

    return archived;
  }

  // 检查 INDEX.md 行数是否超限
  async checkLineLimit() {
    const content = await this.fm.readFile('INDEX.md');
    if (!content) return { exceeded: false, lineCount: 0 };

    const lineCount = content.split('\n').length;
    return {
      exceeded: lineCount > this.maxLines,
      lineCount,
      maxLines: this.maxLines
    };
  }

  async routeQuery(userText, currentDate, indexContent, historyDays = 7) {
    const text = userText.trim();
    const range = historyDateRange(text, currentDate);
    const domains = [];
    if (/饮食|吃|喝|早餐|午[餐饭]|晚[餐饭]|食物|营养|热量|千卡/.test(text)) domains.push('diet');
    if (/运动|锻炼|跑步|快走|散步|篮球|健身|游泳|骑行|爬山|消耗/.test(text)) domains.push('exercise');
    const report = /周报|月报|报告|洞察|insight/i.test(text);
    const recall = /上次|之前|说过|聊过|提过|有提到|什么时[间候]|哪天/.test(text) || /聊天|对话/.test(text);
    if (recall) domains.push('chat');
    if (range && !domains.length && !report && range.strategy !== 'exact_date' && !/记录|发生|做了什么/.test(text)) {
      return { files: [], strategy: 'no_match' };
    }
    if (!range && !report && !recall &&
      !(domains.length && /查|看看|记录吗|情况|汇总|统计|多少|怎么样|回顾/.test(text))) {
      return { files: [], strategy: 'no_match' };
    }

    const index = indexContent === undefined ? await this.fm.readFile('INDEX.md') : indexContent;
    const rows = parseIndex(index);
    if (report) {
      const candidates = (await this.fm.listFiles()).filter(file => /^(weekly|insights)\/.+\.md$/.test(file.path));
      const matches = [];
      for (const { path } of candidates) {
        const row = rows.find(entry => entry.path === path);
        const content = path.startsWith('insights/') ? await this.fm.readFile(path) || '' : '';
        const type = content.match(/^type:[ \t]*(\w+)/m)?.[1];
        const weekly = path.startsWith('weekly/') || /\/\d{4}-W\d{2}\.md$|\/weekly-habits-/.test(path) || type === 'weekly_report';
        const monthly = /\/\d{4}-\d{2}\.md$/.test(path) || type === 'monthly_report';
        if ((/周报/.test(text) && !weekly) || (/月报/.test(text) && !monthly)) continue;
        const month = monthly ? path.match(/\d{4}-\d{2}/)?.[0] : null;
        const nextMonth = month && moveDate(month + '-01', 32)?.slice(0, 7);
        const date = path.match(/\d{4}-\d{2}-\d{2}/)?.[0]
          || content.match(/^end_date:[ \t]*(\d{4}-\d{2}-\d{2})/m)?.[1]
          || (nextMonth ? moveDate(nextMonth + '-01', -1) : null);
        const start = content.match(/^start_date:[ \t]*(\d{4}-\d{2}-\d{2})/m)?.[1]
          || (month ? month + '-01' : weekly && date ? moveDate(date, -6) : date);
        if (range && (!date || !start || date < range.start || start > range.end)) continue;
        matches.push({ path, date, summary: row?.summary });
      }
      matches.sort((a, b) => (b.date || b.path).localeCompare(a.date || a.path));
      return { files: matches.map(item => item.path), strategy: 'reports' };
    }

    if (recall && !range) {
      const term = text.replace(/^.*?(?:上次|之前|曾经)(?:我)?(?:说|提|聊)(?:过|到)?/, '')
        .replace(/^(?:我的|我那台|我的那台)/, '')
        .replace(/(?:是)?什[么麼]时[候间].*$|(?:是)?哪天.*$|怎么了[？?。！!]*$|怎么样了?[？?。！!]*$|[？?。！!]$/g, '').trim();
      const matches = rows.filter(row => /^(archive\/)?chat\//.test(row.path))
        .map(row => ({
          ...row,
          score: row.summary.split(/[、，,；;｜|]/).reduce((score, topic) => {
            const keyword = topic.trim();
            return score + (keyword.length >= 2 && (text.includes(keyword) || (term.length >= 2 && keyword.includes(term))) ? keyword.length : 0);
          }, 0),
        }))
        .filter(row => row.score > 0)
        .sort((a, b) => b.score - a.score || b.path.localeCompare(a.path));
      if (matches.length > 0) return { files: matches.slice(0, 8).map(row => row.path), strategy: 'topic', term };
      if (term !== text && term.length >= 2 && term.length <= 30) {
        const paths = (await this.fm.listFiles()).map(file => file.path)
          .filter(path => /^(archive\/)?chat\/\d{4}-\d{2}-\d{2}\.md$/.test(path))
          .sort((a, b) => b.slice(-13).localeCompare(a.slice(-13)));
        const matchingPaths = [];
        for (const path of paths) {
          if ((await this.fm.readFile(path))?.includes(term)) matchingPaths.push(path);
          if (matchingPaths.length >= 3) break;
        }
        if (matchingPaths.length) return { files: matchingPaths, strategy: 'topic', term };
      }
      if (domains.length === 1 && domains[0] === 'chat') return { files: [], strategy: 'topic' };
    }

    const start = range?.start || moveDate(currentDate, 1 - Math.max(1, historyDays));
    const end = range?.end || currentDate;
    const prefixes = domains.length ? domains : ['diet', 'chat'];
    if (!start || !end || start > end) return { files: [], strategy: range?.strategy || 'recent_history' };
    if (start === end) {
      return {
        files: prefixes.map(domain => domain + '/' + start + '.md'),
        strategy: range?.strategy || 'exact_date',
      };
    }
    const candidates = await this.fm.listFiles();
    const files = new Map();
    for (const { path } of candidates) {
      const match = path.match(/^(?:archive\/)?(diet|chat|exercise)\/(\d{4}-\d{2}-\d{2})\.md$/);
      if (!match || !prefixes.includes(match[1]) || match[2] < start || match[2] > end) continue;
      const key = match[1] + '/' + match[2] + '.md';
      if (!files.has(key) || path === key) files.set(key, path);
    }
    return {
      files: [...files.values()].sort((a, b) => b.slice(-13).localeCompare(a.slice(-13))),
      strategy: range?.strategy || 'recent_history',
    };
  }

  // ===== 内部方法 =====

  // 为文件生成一行摘要
  async _generateFileSummary(file) {
    const content = await this.fm.readFile(file.path);
    if (!content) return '空文件';

    const path = file.path;

    if (path === 'CLAUDE.md') return 'AI 角色与行为规范';
    if (path === 'PROFILE.md') {
      const weightMatch = content.match(/初始体重:\s*(\d+)/);
      const goalMatch = content.match(/目标体重:\s*(\d+)/);
      return `用户档案 ${weightMatch ? weightMatch[1] + 'kg' : ''}→${goalMatch ? goalMatch[1] + 'kg' : ''}`;
    }
    if (path === 'BODY_METRICS.md') {
      const weightMatch = content.match(/体重:\s*([\d.]+)kg/);
      return `当前体重 ${weightMatch ? weightMatch[1] + 'kg' : '未知'}`;
    }

    if (path.startsWith('rules/')) {
      const firstLine = content.split('\n').find(l => l.startsWith('#'));
      return firstLine ? firstLine.replace('# ', '') : '规则文件';
    }

    if (/^(archive\/)?diet\//.test(path)) {
      const dateStr = path.match(/\d{4}-\d{2}-\d{2}/)?.[0] || path.split('/').pop();
      const calMatch = content.match(/total_calories:\s*~?(\d+)/);
      const meals = content.match(/## (\S+)/g) || [];
      const mealList = meals.map(m => m.replace('## ', '')).join(', ');
      return memoryIndexSummary(path, content, `${dateStr} | ~${calMatch ? calMatch[1] : '?'} kcal | ${mealList}`);
    }

    if (/^(archive\/)?chat\//.test(path)) return memoryIndexSummary(path, content, dailyIndexSummary(content));

    if (path.startsWith('exercise/')) {
      const dateStr = path.replace('exercise/', '').replace('.md', '');
      const kcalMatch = content.match(/总估算消耗[::]\s*[~≈约]?\s*(\d+)\s*k?cal/i);
      const minMatch = content.match(/总时长[::]\s*(\d+)\s*分钟/);
      const countMatch = content.match(/记录次数[::]\s*(\d+)\s*次/);
      return `${dateStr} | ${countMatch ? countMatch[1] + ' 次运动' : '无记录'} | ${minMatch ? minMatch[1] + ' 分钟' : ''} | ~${kcalMatch ? kcalMatch[1] : 0} kcal`;
    }

    if (path.startsWith('insights/')) {
      const typeMatch = content.match(/type:\s*(\w+)/);
      const titleMatch = content.match(/# (.+)/);
      const typeLabel = typeMatch ? {
        weekly_report: '周报',
        monthly_report: '月报',
        pattern_analysis: '模式分析'
      }[typeMatch[1]] || '洞察' : '洞察';
      return `${typeLabel} ${titleMatch ? titleMatch[1].replace(/[#📊🔍]/g, '').trim() : ''}`;
    }

    if (path.startsWith('archive/')) {
      return `归档: ${path.split('/').pop()}`;
    }

    return path.split('/').pop();
  }
}
