import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mergeHabitObservations, readHabitArchive, renderHabitArchive } from '../js/learned-habits.js';
import { renderLearnedHabits } from '../js/learned-habits-view.js';

test('习惯查看使用分类和当前状态，内部字段只留在档案', () => {
  const state = readHabitArchive();
  mergeHabitObservations(state, [
    { section: '运动规律', topic: '午饭后散步', date: '2026-10-01', quote: '我午饭后去散步了' },
    { section: '运动规律', topic: '午饭后散步', date: '2026-10-02', quote: '今天也散步了' },
  ]);
  state.entries[0].id = 'internal-only-id';
  state.entries[0].history = [{ date: '2026-09-29', label: '改为午饭后散步', topic: '早晨散步' }];
  state.habitScannedThrough = '2026-10-02';
  const archive = renderHabitArchive(state, '2026-10-03');
  const html = renderLearnedHabits(archive, '2026-12-07');
  assert.match(archive, /habitState:.*internal-only-id/);
  assert.doesNotMatch(html, /habitState|internal-only-id|habitScannedThrough|version: 2/);
  assert.match(html, /<h2>运动规律<\/h2>/);
  assert.doesNotMatch(html, /<h2>情绪与压力<\/h2>/);
  assert.match(html, /近期未观察到 · 最近观察 2026-10-02/);
  assert.match(html, /<details><summary>查看依据与变更<\/summary>.*今天也散步了.*早晨散步/);
});

test('旧档案保留长条目和更新日志，正文按文本转义', () => {
  const topic = '早餐搭配记录：' + '原始搭配。'.repeat(24) + '最后一条明细 <旧标记>';
  const legacy = `# AI 学习到的用户习惯\n\n## 饮食习惯\n- ${topic}\n\n## 更新日志\n- 从旧档迁移`;
  const html = renderLearnedHabits(legacy, '2026-12-07');
  const preview = html.match(/<p class="learned-habit-topic">([^<]+)<\/p>/)?.[1];
  assert.equal(preview, Array.from(topic).slice(0, 60).join('') + '…');
  assert.match(html, /待核实/);
  assert.match(html, /<summary>展开习惯详情<\/summary>.*最后一条明细 &lt;旧标记&gt;/);
  assert.match(html, /<summary>更新日志<\/summary>.*从旧档迁移/);
  assert.match(renderLearnedHabits(null), /还没有学到的习惯/);
});
