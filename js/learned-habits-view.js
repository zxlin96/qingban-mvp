import { HABIT_SECTIONS, habitStatus, readHabitArchive } from './learned-habits.js';
import { escapeHtml, renderInlineMarkdown } from './md-render.js';

export function renderLearnedHabits(content, date) {
  const { entries, legacyNotes } = readHabitArchive(content);
  const sections = HABIT_SECTIONS.map(section => {
    const habits = entries.filter(entry => entry.section === section);
    if (!habits.length) return '';
    return `<section class="learned-habits-section"><h2>${escapeHtml(section)}</h2><ul>${habits.map(entry => {
      const topic = entry.topic.trim();
      const characters = Array.from(topic.replace(/\s+/g, ' '));
      const long = characters.length > 90;
      const preview = long ? characters.slice(0, 60).join('') + '…' : topic;
      const evidence = entry.evidence.filter(item => typeof item?.date === 'string' && typeof item.quote === 'string');
      const recentEvidence = evidence.slice(-3);
      const lastSeen = recentEvidence.at(-1)?.date;
      const status = habitStatus({ ...entry, evidence }, date);
      const history = Array.isArray(entry.history) ? entry.history.filter(item => typeof item?.topic === 'string') : [];
      const details = [
        long ? `<p>${renderInlineMarkdown(topic)}</p>` : '',
        ...recentEvidence.map(({ date, quote }) => `<p><span>对话依据 ${escapeHtml(date)}</span> ${escapeHtml(quote)}</p>`),
        ...history.map(({ date, label, topic }) => `<p><span>${escapeHtml(date || '')}</span> ${escapeHtml(label || '')} ${escapeHtml(topic)}</p>`),
      ].join('');
      const detailTypes = [recentEvidence.length && '依据', history.length && '变更'].filter(Boolean);
      const detailLabel = long ? '展开习惯详情' : '查看' + detailTypes.join('与');
      return `<li>
        <p class="learned-habit-topic">${renderInlineMarkdown(preview)}</p>
        <p class="learned-habit-meta">${status}${lastSeen ? ' · 最近观察 ' + escapeHtml(lastSeen) : ''}</p>
        ${details ? `<details><summary>${detailLabel}</summary>${details}</details>` : ''}
      </li>`;
    }).join('')}</ul></section>`;
  }).join('');
  const notes = Array.isArray(legacyNotes) && legacyNotes.length
    ? `<details class="learned-habits-notes"><summary>更新日志</summary>${legacyNotes.map(note => `<p>${renderInlineMarkdown(note)}</p>`).join('')}</details>`
    : '';
  return `<div class="learned-habits">${sections || '<p class="memory-empty">还没有学到的习惯</p>'}${notes}</div>`;
}
