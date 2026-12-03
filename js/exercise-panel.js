import { ExerciseLibrary } from './exercise-library.js';
import { ExerciseManager } from './exercise-manager.js';
import { escapeHtml } from './md-render.js';

const attr = value => escapeHtml(value ?? '').replaceAll('"', '&quot;');
const PAGE_SIZE = 30;
const ACTIVITY_ICONS = {
  walk: 'runner', run: 'runner', hike: 'runner', gym: 'dumbbell',
  basketball: 'ball', badminton: 'ball'
};

export class ExercisePanel {
  constructor(manager, addRecord, reportError) {
    this.manager = manager;
    this.addRecord = addRecord;
    this.reportError = reportError;
    this.overlay = document.getElementById('exerciseOverlay');
    this.feedback = document.getElementById('exerciseFeedback');
    this.home = document.getElementById('exerciseHome');
    this.editor = document.getElementById('exerciseEditor');
    this.history = document.getElementById('exerciseHistory');
    this.progress = document.getElementById('exerciseProgress');
    this.startButton = document.getElementById('exerciseStrengthStart');
    this.days = document.getElementById('exerciseHistoryDays');
    this.type = document.getElementById('exerciseHistoryType');
    this.type.innerHTML = '<option value="">全部类型</option>' + ExercisePanel.typeOptions();
    this.type.querySelector('[value="gym"]').textContent = '力量训练与健身房';
    this.records = [];
    this.visibleCount = PAGE_SIZE;
    this.refreshSequence = 0;

    this.startButton.addEventListener('click', () => this.startStrength());
    document.getElementById('exerciseManualAdd').addEventListener('click', () => this.renderAddChoices());
    document.getElementById('exerciseJumpHistory').addEventListener('click', () => {
      const heading = document.getElementById('exerciseHistoryTitle');
      heading.focus({ preventScroll: true });
      heading.scrollIntoView({ block: 'start' });
    });
    for (const field of [this.days, this.type]) {
      field.addEventListener('change', () => {
        this.visibleCount = PAGE_SIZE;
        this.renderHistory();
      });
    }
    this.history.addEventListener('click', event => {
      const button = event.target.closest('button');
      if (button?.id === 'exerciseHistoryMore') {
        this.visibleCount += PAGE_SIZE;
        this.renderHistory();
        this.history.querySelectorAll('[data-record]')[this.visibleCount - PAGE_SIZE]?.focus();
      }
      if (button?.hasAttribute('data-record')) {
        const record = this.records[Number(button.dataset.record)];
        if (record) this.renderDetails(record);
      }
    });
  }

  static typeOptions(selected) {
    return ExerciseManager.MET_TABLE.map(type =>
      `<option value="${type.typeKey}"${type.typeKey === selected ? ' selected' : ''}>${type.label}</option>`
    ).join('');
  }

  static activityBadge(typeKey) {
    const icon = Object.hasOwn(ACTIVITY_ICONS, typeKey) ? ACTIVITY_ICONS[typeKey] : 'stopwatch';
    const tone = icon === 'ball' ? ' tone-apricot' : icon === 'dumbbell' ? ' tone-blue' : '';
    return `<span class="icon-badge${tone}"><svg class="ico" aria-hidden="true"><use href="#icon-${icon}"/></svg></span>`;
  }

  async refresh() {
    const version = ++this.refreshSequence;
    const [records, draft] = await Promise.all([this.manager.getHistory(), this.manager.getStrengthDraft()]);
    if (version !== this.refreshSequence) return;
    this.records = records;
    const summary = document.getElementById('exerciseDraftSummary');
    summary.hidden = !draft;
    document.getElementById('exerciseCurrent').classList.toggle('has-draft', !!draft);
    const date = document.getElementById('exerciseDraftDate');
    date.dateTime = draft?.date || '';
    date.textContent = draft?.date || '';
    this.startButton.querySelector('span').textContent = draft ? '继续力量训练' : '开始力量训练';
    const today = this.manager._getToday();
    const weekStart = this.manager._addDays(today, -6);
    const week = ExerciseManager.summarize(records.filter(record => record.date >= weekStart && record.date <= today));
    document.getElementById('exerciseWeekCount').textContent = week.count;
    document.getElementById('exerciseWeekDays').textContent = week.activeDays;
    document.getElementById('exerciseWeekTime').textContent = week.timedCount ? week.totalMin : '—';
    this.renderHistory();
  }

  showFeedback(title, message, type) {
    const heading = document.createElement('strong');
    heading.textContent = title;
    const details = document.createElement('span');
    details.textContent = message;
    const text = document.createElement('div');
    text.append(heading, details);
    const icon = document.createElement('span');
    icon.className = 'exercise-feedback-icon icon-badge';
    icon.innerHTML = `<svg class="ico" aria-hidden="true"><use href="#icon-${type === 'success' ? 'check' : type === 'error' ? 'warn' : 'stopwatch'}"/></svg>`;
    this.feedback.replaceChildren(icon, text);
    this.feedback.classList.toggle('error', type === 'error');
    this.feedback.hidden = false;
    clearTimeout(this.feedbackTimer);
    this.feedbackTimer = setTimeout(() => this.clearFeedback(), 3600);
  }

  clearFeedback() {
    clearTimeout(this.feedbackTimer);
    this.feedback.hidden = true;
  }

  returnHome() {
    this.form = null;
    this.editor.replaceChildren();
    this.editor.hidden = true;
    this.home.hidden = false;
  }

  showEditor(title, html) {
    this.form = null;
    this.home.hidden = true;
    this.editor.hidden = false;
    this.editor.innerHTML = `
      <div class="exercise-editor-heading">
        <button type="button" class="btn" data-back>‹ 运动</button>
        <h2 tabindex="-1">${title}</h2>
      </div>
      ${html}`;
    this.editor.querySelector('[data-back]').addEventListener('click', () => this.returnHome());
    this.editor.querySelector('h2').focus();
    this.editor.scrollTop = 0;
  }

  renderHistory() {
    const today = this.manager._getToday();
    const since = this.days.value === 'all' ? '' : this.manager._addDays(today, 1 - Number(this.days.value));
    const records = this.records.filter(r => r.date >= since && (this.days.value === 'all' || r.date <= today)
      && (!this.type.value || r.typeKey === this.type.value));
    const stats = ExerciseManager.buildProgress(records);
    const minutes = stats.timedCount ? `${stats.totalMin} 分钟` : '未记录';
    let progress = this.days.value === '7' && !this.type.value ? '' : `
      <div class="exercise-overview">
        <div><strong>${stats.count} 次</strong><span>运动次数</span></div>
        <div><strong>${stats.activeDays} 天</strong><span>活跃天数</span></div>
        <div><strong>${minutes}</strong><span>累计时长</span></div>
      </div>`;
    if (stats.activities.length) {
      progress += '<details class="exercise-progress-card"><summary>各项运动统计</summary>' +
        stats.activities.map(item => {
          const values = [`${item.count} 次`, `${item.totalMin} 分钟`];
          if (item.totalKm) values.push(`${item.totalKm} 公里`);
          if (item.pace) values.push(`平均 ${item.pace}`);
          return `<p><strong>${ExerciseManager.getDef(item.typeKey).label}</strong> · ${values.join(' · ')}</p>`;
        }).join('') + '</details>';
    }
    if (stats.strength.length) {
      progress += '<details class="exercise-progress-card"><summary>力量进步</summary>' +
        stats.strength.map(item => `
          <div class="exercise-progress-action">
            <strong>${escapeHtml(item.name)}</strong>
            ${item.maxLoadKg == null ? '' : `<span class="exercise-secondary"> · 最高记录 ${item.maxLoadKg} kg</span>`}
            ${item.recent.map(entry => `<p><time>${escapeHtml(entry.date)}</time> · ${entry.sets.length} 组 · ${escapeHtml(entry.sets.map(ExerciseManager.formatSet).join(' / '))}</p>`).join('')}
          </div>`).join('') + '</details>';
    }
    const opened = [...this.progress.querySelectorAll('details[open] summary')].map(summary => summary.textContent);
    this.progress.innerHTML = progress;
    for (const detail of this.progress.querySelectorAll('details')) {
      detail.open = opened.includes(detail.querySelector('summary').textContent);
    }

    const groups = new Map();
    const visible = new Set(records.slice(0, this.visibleCount));
    this.records.forEach((record, index) => {
      if (!visible.has(record)) return;
      if (!groups.has(record.date)) groups.set(record.date, []);
      const values = ExercisePanel.recordMetrics(record);
      if (record.time) values.unshift(record.time);
      groups.get(record.date).push(`
        <button type="button" class="exercise-record-row" data-record="${index}">
          ${ExercisePanel.activityBadge(record.typeKey)}
          <span class="exercise-record-main">${escapeHtml(record.name)}
            <span class="exercise-record-metrics">${escapeHtml(values.join(' · '))}</span>
          </span>
          <span aria-hidden="true">›</span>
        </button>`);
    });
    const yesterday = this.manager._addDays(today, -1);
    this.history.innerHTML = records.length ? [...groups].map(([date, rows]) => `
      <div class="exercise-day-group">
        <div class="exercise-day-label">${date === today ? '今天' : date === yesterday ? '昨天' : escapeHtml(date)}</div>
        ${rows.join('')}
      </div>`).join('') : '<p class="exercise-empty">这个范围暂无运动记录</p>';
    if (records.length > this.visibleCount) {
      this.history.insertAdjacentHTML('beforeend', '<button type="button" class="btn" id="exerciseHistoryMore">查看更多记录</button>');
    }
  }

  static recordMetrics(record) {
    const values = [record.durationMin == null ? '时长未记录' : `${record.durationMin} 分钟`];
    if (record.exercises) {
      const setCount = record.exercises.reduce((sum, action) => sum + action.sets.length, 0);
      values.unshift(`${record.exercises.length} 个动作 · ${setCount} 组`);
    }
    if (record.distanceKm) {
      values.push(`${record.distanceKm} 公里`, ExerciseManager.formatPace(record.typeKey, record.durationMin, record.distanceKm));
    }
    if (record.kcal != null) values.push(`约 ${record.kcal} kcal`);
    return values.filter(Boolean);
  }

  renderDetails(record) {
    const detail = record.exercises?.map(action => `
      <div class="exercise-progress-card"><strong>${escapeHtml(action.name)}</strong>
        <ol>${action.sets.map(set => '<li>' + escapeHtml(ExerciseManager.formatSet(set)) + '</li>').join('')}</ol>
      </div>`).join('') || '';
    this.showEditor('训练明细', `
      <div class="exercise-detail">
        <h3 class="panel-heading">${ExercisePanel.activityBadge(record.typeKey)} ${escapeHtml(record.name)}</h3>
        <p>${escapeHtml(record.date)} ${escapeHtml(record.time || '')} · ${ExerciseManager.intensityLabel(record.intensity)}强度</p>
        <p>${escapeHtml(ExercisePanel.recordMetrics(record).join(' · '))}</p>
        ${record.note ? `<p class="exercise-note">${escapeHtml(record.note)}</p>` : ''}
      </div>
      ${detail}
      <div class="exercise-start-actions">
        <button type="button" class="btn accent" id="exerciseEditRecord">编辑记录</button>
        <button type="button" class="btn" id="exerciseDeleteRecord">删除记录</button>
      </div>`);
    this.editor.querySelector('#exerciseEditRecord').addEventListener('click', () =>
      this.renderForm(structuredClone(record), 'edit'));
    this.editor.querySelector('#exerciseDeleteRecord').addEventListener('click', async event => {
      if (!confirm('删除这条运动记录？已联动的习惯打卡会保留。')) return;
      const button = event.currentTarget;
      button.disabled = true;
      try {
        await this.manager.deleteRecord(record.id);
        if (this.editor.contains(button)) this.returnHome();
      } catch (error) {
        this.reportError(error);
        button.disabled = false;
      }
    });
  }

  renderAddChoices() {
    this.showEditor('补录训练', `
      <div class="exercise-start-actions">
        <button type="button" class="btn" id="exerciseAddStrength">力量训练</button>
        <button type="button" class="btn" id="exerciseAddActivity">有氧、球类及其他</button>
      </div>`);
    this.editor.querySelector('#exerciseAddStrength').addEventListener('click', () => this.startStrength(true));
    this.editor.querySelector('#exerciseAddActivity').addEventListener('click', () => this.renderForm({
      typeKey: 'walk', date: this.manager._getToday(), time: this.manager._nowHHMM(), intensity: 'medium'
    }, 'new'));
  }

  async startStrength(expandDetails = false) {
    const previousView = this.editor.firstElementChild;
    try {
      const draft = await this.manager.startStrengthDraft();
      await this.refresh();
      if (this.overlay.style.display !== 'flex') return;
      if (previousView === this.editor.firstElementChild) this.renderForm(draft, 'draft', expandDetails);
    } catch (error) {
      this.reportError(error);
    }
  }

  renderForm(record, mode, expandDetails = mode === 'edit') {
    const strength = Array.isArray(record.exercises);
    const title = mode === 'edit' ? '编辑训练' : strength ? '力量训练' : '补录运动';
    const fields = `
        <div class="exercise-form-grid">
          <label>日期<input class="settings-input" name="date" type="date" value="${attr(record.date)}" max="${attr([record.date, this.manager._getToday()].sort().at(-1))}" required></label>
          <label>时间<input class="settings-input" name="time" type="time" value="${attr((record.time || '').padStart(5, '0'))}" required></label>
          <label>${strength ? '训练名称（可选）' : '运动名称（可选）'}<input class="settings-input" name="name" maxlength="80" value="${attr(record.name)}" placeholder="${strength ? '力量训练' : '使用运动类型名称'}"></label>
          ${strength ? '' : `<label>运动类型<select class="settings-input" name="typeKey">${ExercisePanel.typeOptions(record.typeKey)}</select></label>`}
          <label>时长（分钟${strength ? '，可选' : ''}）<input class="settings-input" name="durationMin" type="number" min="1" step="1" value="${attr(record.durationMin)}" ${strength ? '' : 'required'}></label>
          ${strength ? '' : `<label>距离（公里，可选）<input class="settings-input" name="distanceKm" type="number" min="0.001" step="any" value="${attr(record.distanceKm)}"></label>`}
          <label>强度<select class="settings-input" name="intensity">
            ${[['low', '轻松'], ['medium', '中等'], ['high', '剧烈']].map(([value, label]) =>
              `<option value="${value}"${record.intensity === value ? ' selected' : ''}>${label}</option>`).join('')}
          </select></label>
        </div>
        <label>备注（可选）<textarea class="settings-input" name="note" rows="2" maxlength="1000">${escapeHtml(record.note || '')}</textarea></label>`;
    this.showEditor(title, `
      <form class="exercise-editor-form">
        ${strength ? `<details class="exercise-progress-card exercise-training-fields"${expandDetails ? ' open' : ''}>
          <summary>日期、时长和备注</summary>${fields}</details>` : fields}
        ${strength ? `
          <label>添加动作<input class="settings-input" id="exerciseActionSearch" type="search" maxlength="80" placeholder="搜索深蹲、卧推等动作" autocomplete="off"></label>
          <div class="exercise-action-results" id="exerciseActionResults"></div>
          <div id="exerciseSetGroups"></div>` : ''}
        <p class="exercise-form-status" role="status" hidden></p>
        <div class="exercise-start-actions">
          <button type="submit" class="btn accent">${mode === 'draft' ? '完成训练' : '保存记录'}</button>
          ${mode === 'draft' ? '<button type="button" class="btn" id="exerciseDiscardDraft">放弃草稿</button>' : ''}
        </div>
      </form>`);
    const form = this.editor.querySelector('form');
    this.form = form;
    form.addEventListener('invalid', event => {
      const details = event.target.closest('details');
      if (details) details.open = true;
    }, true);
    const groups = form.querySelector('#exerciseSetGroups');
    const status = form.querySelector('.exercise-form-status');
    const setStatus = (message) => {
      status.textContent = message;
      status.hidden = !message;
    };
    const readForm = () => {
      Object.assign(record, Object.fromEntries(new FormData(form)));
      groups?.querySelectorAll('[data-set]').forEach(row => {
        const set = record.exercises[Number(row.closest('[data-group]').dataset.group)].sets[Number(row.dataset.set)];
        set.reps = row.querySelector('[data-reps]').value;
        set.loadKg = row.querySelector('[data-load]').value;
      });
    };
    const persist = () => {
      if (mode === 'draft') {
        this.manager.storeStrengthDraft(record.id, record).then(saved => {
          if (this.form === form && !form.dataset.busy && !saved) setStatus('这份草稿已关闭，请返回运动页重试。');
        }).catch(() => {
          if (this.form === form && !form.dataset.busy) setStatus('草稿暂未保存，可以点「完成训练」重试。');
        });
      }
    };
    const renderGroups = () => {
      groups.innerHTML = record.exercises.map((action, index) => {
        const key = ExerciseManager.exerciseKey(action);
        const previous = this.records.find(item => item.id !== record.id
          && ExerciseManager.compareRecords(item, { ...record, id: record.id || '' }) >= 0
          && item.exercises?.some(candidate => ExerciseManager.exerciseKey(candidate) === key));
        const last = previous?.exercises.find(candidate => ExerciseManager.exerciseKey(candidate) === key);
        return `<section class="exercise-progress-card exercise-set-group" data-group="${index}">
          <div class="exercise-group-title"><strong>${escapeHtml(action.name)}</strong>
            <button type="button" class="btn" data-command="remove-action">移除动作</button></div>
          ${last ? `<p class="exercise-secondary">上次 ${escapeHtml(previous.date)} · ${last.sets.length} 组 · ${escapeHtml(last.sets.map(ExerciseManager.formatSet).join(' / '))}</p>` : ''}
          ${action.sets.map((set, i) => `<div class="exercise-set-row" data-set="${i}">
            <span>第 ${i + 1} 组</span>
            <label>次数<input type="number" class="settings-input" min="1" step="1" inputmode="numeric" data-reps value="${attr(set.reps)}"></label>
            <label>负重 kg<input type="number" class="settings-input" min="0" step="any" inputmode="decimal" data-load value="${attr(set.loadKg)}" placeholder="可空"></label>
            <button type="button" class="btn" aria-label="删除第 ${i + 1} 组" data-command="remove-set">×</button>
          </div>`).join('')}
          <button type="button" class="btn" data-command="add-set">＋ 添加一组</button>
        </section>`;
      }).join('');
    };
    if (strength) {
      const search = form.querySelector('#exerciseActionSearch');
      const results = form.querySelector('#exerciseActionResults');
      let options = [];
      const renderOptions = () => {
        const query = search.value.trim();
        if (query) {
          options = ExerciseLibrary.search({ query, limit: 8 })
            .map(item => {
              const { displayName, musclesZh, equipmentZh } = ExerciseLibrary.toCardModel(item.id);
              return { name: displayName, libraryId: item.id, muscles: musclesZh, equipment: equipmentZh };
            });
          options.push({ name: query, libraryId: null, muscles: [] });
        } else {
          const recent = new Map();
          for (const item of this.records) {
            for (const action of item.exercises || []) {
              const key = ExerciseManager.exerciseKey(action);
              if (!recent.has(key) && recent.size < 4) recent.set(key, action);
            }
            if (recent.size === 4) break;
          }
          options = [...recent.values()];
        }
        results.innerHTML = options.map((action, index) => {
          const label = query && !action.libraryId ? '添加自定义动作 · ' + action.name : action.name;
          return `<button type="button" class="btn" data-choice="${index}">${escapeHtml(label)}${action.equipment ? ` · ${escapeHtml(action.equipment)}` : ''}</button>`;
        }).join('');
      };
      search.addEventListener('input', renderOptions);
      search.addEventListener('keydown', event => {
        if (event.key === 'Enter') {
          event.preventDefault();
          results.querySelector('button')?.focus();
        }
      });
      results.addEventListener('click', event => {
        const target = event.target.closest('[data-choice]');
        if (!target) return;
        readForm();
        const { name, libraryId, muscles } = options[Number(target.dataset.choice)];
        const action = { name, libraryId, muscles, sets: [{ reps: '', loadKg: '' }] };
        const key = ExerciseManager.exerciseKey(action);
        let index = record.exercises.findIndex(item => ExerciseManager.exerciseKey(item) === key);
        if (index === -1) index = record.exercises.push(action) - 1;
        search.value = '';
        renderGroups();
        renderOptions();
        const group = groups.querySelectorAll('[data-group]')[index];
        (group.querySelector('[data-reps]') || group.querySelector('[data-command="add-set"]')).focus();
        persist();
      });
      groups.addEventListener('click', event => {
        const target = event.target.closest('[data-command]');
        if (!target) return;
        readForm();
        const index = Number(target.closest('[data-group]').dataset.group);
        const action = record.exercises[index];
        const command = target.dataset.command;
        if (command === 'remove-action') record.exercises.splice(index, 1);
        if (command === 'add-set') action.sets.push({ reps: '', loadKg: '' });
        if (command === 'remove-set') action.sets.splice(Number(target.closest('[data-set]').dataset.set), 1);
        renderGroups();
        if (command === 'add-set') {
          const rows = groups.querySelectorAll('[data-group]')[index].querySelectorAll('[data-reps]');
          rows[rows.length - 1].focus();
        }
        persist();
      });
      renderGroups();
      renderOptions();
    }
    form.addEventListener('input', event => {
      if (event.target.id === 'exerciseActionSearch') return;
      readForm();
      if (strength && (event.target.name === 'date' || event.target.name === 'time')) renderGroups();
      persist();
    });
    const lockForm = (locked) => {
      form.dataset.busy = locked ? 'true' : '';
      for (const element of form.elements) element.disabled = locked;
    };
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (form.dataset.busy) return;
      readForm();
      setStatus('');
      lockForm(true);
      try {
        if (mode === 'edit') await this.manager.updateRecord(record.id, record);
        else await this.addRecord({ ...record, draftId: mode === 'draft' ? record.id : undefined, source: 'panel' });
        if (this.form === form) this.returnHome();
      } catch (error) {
        setStatus(error.message);
      } finally {
        lockForm(false);
      }
    });
    form.querySelector('#exerciseDiscardDraft')?.addEventListener('click', async () => {
      if (!confirm('放弃这份力量训练草稿？')) return;
      lockForm(true);
      try {
        await this.manager.storeStrengthDraft(record.id);
        if (this.form === form) this.returnHome();
        await this.refresh();
      } catch (error) {
        setStatus(error.message);
      } finally {
        lockForm(false);
      }
    });
  }
}
