// on-demand-loader.js — 长期记忆按需索引加载器
// 职责：读 INDEX.md → routeQuery 路由 → 按清单 readFile → token 预算截断 → 结构化日志
// 依赖：IndexManager（路由）、FileManager（读取）
// 不负责：INDEX.md 重建、文件内容生成、LLM 调用

// Strategy 枚举：exact_date / this_week / last_month / insights / recent_n_days / no_match / no_index / summary_recent_n / fallback_full
// TaskType 枚举：habit_refresh / weekly_report / monthly_report / integrity_check / new_day_welcome

import { budgetHistory, historyBudget } from './context-budget.js';
import { activeRecallQuery, relatedExperience, relatedTraining, sameExperience } from './experience-memory.js';
import { moveDate, parseIndex } from './index-manager.js';

const FILE_PREFIX_WHITELIST = ['diet/', 'chat/', 'exercise/', 'weekly/', 'insights/', 'archive/'];
const EXPERIENCE_PATH = /^(?:archive\/)?(?:chat|diet)\/(\d{4}-\d{2}-\d{2})(?:-upgrade)?\.md$/;

export class OnDemandLoader {
  constructor(indexManager, fileManager) {
    this.indexManager = indexManager;
    this.fm = fileManager;
    this._indexCache = null;
    this._indexCacheValid = false;
    this._indexRevision = 0;
    this._stats = [];
  }

  // ===== 索引缓存 =====

  async _readIndex() {
    if (this._indexCacheValid && this._indexCache !== null) {
      return this._indexCache;
    }
    try {
      const revision = this._indexRevision;
      const index = await this.fm.readFile('INDEX.md');
      if (revision !== this._indexRevision) return this._readIndex();
      this._indexCache = index;
      this._indexCacheValid = true;
      return this._indexCache;
    } catch (e) {
      console.warn('[OnDemand] 读取 INDEX.md 失败:', e.message);
      return null;
    }
  }

  invalidateIndexCache() {
    this._indexCache = null;
    this._indexCacheValid = false;
    this._indexRevision++;
  }

  // 对话历史共用一个预算，索引行和省略提示也计入。
  async loadForChat(userText, currentDate, { healthReview = false } = {}) {
    const settings = window.QINGBAN_SETTINGS || {};
    const days = settings.historyDays ?? 7;
    const index = await this._readIndex();
    const route = await this.indexManager.routeQuery(userText, currentDate, index, days);
    const budget = historyBudget();
    const rows = parseIndex(index);
    const directLookup = ['reports', 'topic'].includes(route.strategy)
      || (!['no_match', 'relative_day'].includes(route.strategy) && /查|回顾|看看|记录|统计|汇总|哪些|什么|几次/.test(userText));
    const recalled = budget > 0 && (!directLookup || healthReview)
      ? await this._loadRelatedExperiences(userText, currentDate, rows) : [];
    const memories = healthReview ? recalled.slice(0, 1) : recalled;
    const indexLines = route.strategy === 'no_match' && days > 0
      && !memories.length
      ? rows.filter(row => /^chat\//.test(row.path)
          && row.path.slice(5, 15) <= currentDate
          && row.path.slice(5, 15) >= moveDate(currentDate, 1 - days))
        .sort((a, b) => b.path.localeCompare(a.path)).slice(0, 3)
        .map(row => '- ' + row.path + ' — ' + row.summary.slice(0, 80))
      : [];
    const files = await this._readFilesWithWhitelist(route.files, true);
    if (route.term) {
      for (const file of files) {
        const match = file.content.lastIndexOf(route.term);
        if (match > 200) file.content = '…\n' + file.content.slice(match - 120);
      }
    }
    const contextFiles = [...memories, ...files.filter(file => !memories.some(memory => memory.path === file.path))];
    const result = {
      ...budgetHistory(contextFiles, indexLines, budget),
      strategy: memories.length && route.strategy === 'no_match' ? 'related_experiences' : route.strategy,
      requestedCount: route.files.length + memories.length,
      loadedCount: contextFiles.length,
    };
    const { text, ...stats } = result;
    this._logLoad({ ...stats, taskType: null });
    return result;
  }

  async _loadRelatedExperiences(userText, currentDate, rows) {
    const { area, kinds } = activeRecallQuery(userText);
    if (!area && kinds.length === 0) return [];
    try {
      const training = area ? await this._findRecentTraining(currentDate, area) : [];
      const stories = kinds.length > 0 ? await this._findPastExperiences(currentDate, kinds, rows) : [];
      return [...training.slice(0, 1), ...stories, ...training.slice(1)].slice(0, 2);
    } catch (error) {
      console.warn('[OnDemand] 相关旧经历加载失败:', error.message);
      return [];
    }
  }

  async _findRecentTraining(currentDate, area) {
    const paths = Array.from({ length: 8 }, (_, age) => 'exercise/' + moveDate(currentDate, -age) + '.md');
    const files = await this._readFilesWithWhitelist(paths, true);
    return files.map(file => relatedTraining(file.path, file.content, area)).filter(Boolean).slice(0, 2);
  }

  async _findPastExperiences(currentDate, kinds, rows) {
    const dated = rows.filter(row => {
      const date = row.path.match(EXPERIENCE_PATH)?.[1];
      return date && date < currentDate;
    });
    const byDate = (a, b) => b.match(EXPERIENCE_PATH)[1].localeCompare(a.match(EXPERIENCE_PATH)[1])
      || Number(a.startsWith('archive/')) - Number(b.startsWith('archive/'));
    const tagged = dated.filter(row => row.experienceKinds?.some(kind => kinds.includes(kind)))
      .map(row => row.path).sort(byDate).slice(0, 24);
    const stories = await this._readExperiences(tagged, kinds);
    // 首次升级与旧备份的索引可能尚无经历标签，按需回查一批旧文件。
    if (stories.length < 2) {
      const taggedPaths = new Set(dated.filter(row => row.experienceKinds).map(row => row.path));
      const candidates = await this.fm.listFilePaths();
      const legacy = candidates.filter(path => {
        const date = path.match(EXPERIENCE_PATH)?.[1];
        return date && date < currentDate && !taggedPaths.has(path);
      }).sort(byDate).slice(0, 180);
      for (let offset = 0; offset < legacy.length && stories.length < 6; offset += 12) {
        stories.push(...await this._readExperiences(legacy.slice(offset, offset + 12), kinds));
      }
    }
    stories.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
    const selected = [];
    for (const story of stories) {
      if (!selected.some(item => sameExperience(item.key, story.key))) selected.push(story);
      if (selected.length === 2) break;
    }
    return selected;
  }

  async _readExperiences(paths, kinds) {
    const stories = await Promise.all(paths.map(async path => {
      const content = await this.fm.readFile(path);
      return content ? relatedExperience(path, content, kinds) : null;
    }));
    return stories.filter(Boolean);
  }

  // ===== 总结场景按需加载 =====

  async loadForSummary(params) {
    const { taskType, currentDate, targetDays, dateRange, exactDate } = params;

    // 入参校验
    this._validateSummaryParams(params);

    const indexContent = await this._readIndex();
    let paths = [];
    let strategy = '';

    if (!indexContent) {
      strategy = 'no_index';
      paths = this._fallbackPathsForSummary(params);
    } else if (taskType === 'habit_refresh') {
      const chatPaths = this._extractPathsFromIndex('chat/', targetDays, currentDate);
      paths = chatPaths;
      strategy = 'summary_recent_n';
    } else if (taskType === 'weekly_report' || taskType === 'monthly_report') {
      const dietPaths = this._extractPathsByDateRange('diet/', dateRange);
      const chatPaths = this._extractPathsByDateRange('chat/', dateRange);
      paths = [...dietPaths, ...chatPaths];
      strategy = taskType === 'weekly_report' ? 'this_week' : 'last_month';
    } else if (taskType === 'integrity_check' || taskType === 'new_day_welcome') {
      paths = [`chat/${exactDate}.md`, `diet/${exactDate}.md`];
      strategy = 'exact_date';
    }

    const files = await this._readFilesWithWhitelist(paths);
    const result = {
      files,
      strategy,
      requestedCount: paths.length,
      loadedCount: files.length,
      savedTokens: 0
    };
    this._logLoad({
      strategy, requestedCount: result.requestedCount, loadedCount: files.length, savedTokens: 0, taskType
    });
    return result;
  }

  _validateSummaryParams(params) {
    const { taskType, targetDays, dateRange, exactDate } = params;
    if (taskType === 'habit_refresh' && !targetDays) {
      throw new TypeError('habit_refresh 需要 targetDays 参数');
    }
    if ((taskType === 'weekly_report' || taskType === 'monthly_report') && !dateRange) {
      throw new TypeError(`${taskType} 需要 dateRange 参数`);
    }
    if ((taskType === 'integrity_check' || taskType === 'new_day_welcome') && !exactDate) {
      throw new TypeError(`${taskType} 需要 exactDate 参数`);
    }
  }

  _fallbackPathsForSummary(params) {
    const { taskType, currentDate, targetDays, exactDate } = params;
    if (taskType === 'habit_refresh') {
      const paths = [];
      const base = new Date(currentDate);
      for (let i = 0; i < targetDays; i++) {
        const d = new Date(base);
        d.setDate(d.getDate() - i);
        paths.push(`chat/${d.toISOString().substring(0, 10)}.md`);
      }
      return paths;
    }
    if (taskType === 'integrity_check' || taskType === 'new_day_welcome') {
      return [`chat/${exactDate}.md`, `diet/${exactDate}.md`];
    }
    return [];
  }

  _extractPathsFromIndex(prefix, days, baseDate) {
    if (!this._indexCache) return [];
    const dateSet = new Set();
    for (let i = 0; i < days; i++) {
      dateSet.add(moveDate(baseDate, -i));
    }
    const paths = [];
    const regex = new RegExp(`- (${prefix}(\\d{4}-\\d{2}-\\d{2})\\.md)`);
    for (const line of this._indexCache.split('\n')) {
      const match = line.match(regex);
      if (match && dateSet.has(match[2])) {
        paths.push(match[1]);
      }
    }
    return paths;
  }

  _extractPathsByDateRange(prefix, dateRange) {
    if (!this._indexCache || !dateRange) return [];
    const { start, end } = dateRange;
    const paths = [];
    const regex = new RegExp(`- (${prefix}(\\d{4}-\\d{2}-\\d{2})\\.md)`);
    for (const line of this._indexCache.split('\n')) {
      const match = line.match(regex);
      if (match && match[2] >= start && match[2] <= end) {
        paths.push(match[1]);
      }
    }
    return paths;
  }

  // ===== 文件读取（带白名单校验） =====

  async _readFilesWithWhitelist(paths, fallbackArchive = false) {
    const files = [];
    for (const path of paths) {
      if (!FILE_PREFIX_WHITELIST.some(p => path.startsWith(p))) {
        console.error(`[OnDemand] 路径不在白名单内，拒绝加载: ${path}`);
        continue;
      }
      try {
        let source = path;
        let content = await this.fm.readFile(path);
        if (!content && fallbackArchive && /^(diet|chat|exercise)\/\d{4}-\d{2}-\d{2}\.md$/.test(path)) {
          source = 'archive/' + path;
          content = await this.fm.readFile(source);
        }
        if (content) {
          const dateMatch = path.match(/(\d{4}-\d{2}-\d{2})/);
          files.push({
            path: source,
            date: dateMatch ? dateMatch[1] : null,
            content
          });
        }
      } catch (e) {
        console.warn(`[OnDemand] 读取文件失败: ${path}`, e.message);
      }
    }
    return files;
  }

  // ===== 日志与统计 =====

  _logLoad(stat) {
    try {
      const logEntry = {
        ...stat,
        timestamp: new Date().toISOString(),
        userTextPreview: stat.userText ? stat.userText.substring(0, 50) : undefined
      };
      delete logEntry.userText;
      console.log('[OnDemand]', logEntry);
      this._stats.push(logEntry);
      if (this._stats.length > 100) this._stats.shift();
    } catch (e) {
      // 日志写入失败静默忽略
    }
  }

  getStats(date) {
    const records = date
      ? this._stats.filter(r => r.timestamp.startsWith(date))
      : this._stats;

    const byStrategy = {};
    let totalSavedTokens = 0;
    let totalRequestedFiles = 0;
    let totalLoadedFiles = 0;

    for (const r of records) {
      byStrategy[r.strategy] = (byStrategy[r.strategy] || 0) + 1;
      totalSavedTokens += r.savedTokens || 0;
      totalRequestedFiles += r.requestedCount || 0;
      totalLoadedFiles += r.loadedCount || 0;
    }

    return {
      byStrategy,
      totalSavedTokens,
      totalRequestedFiles,
      totalLoadedFiles,
      avgLoadedFiles: records.length > 0 ? totalLoadedFiles / records.length : 0,
      count: records.length
    };
  }
}
