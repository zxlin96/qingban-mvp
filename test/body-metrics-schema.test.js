import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BODY_MEASUREMENT_VERSION, BODY_METRICS } from '../js/body-metrics-schema.js';
import { BODY_HISTORY_KEY, bodyAnalysisContext, compareBodyMetric, parseBodyReportRecognition, readBodyMeasurements, saveBodyReport } from '../js/body-measurements.js';
import { recordBodyMeasurement } from '../js/scale-manager.js';
import { AutoDream } from '../js/auto-dream.js';
import { buildHealthFeed, loadHealthData, resolveHealthReference } from '../js/health-feed.js';
import { StatsManager } from '../js/stats-manager.js';
import { LLMService } from '../js/llm-service.js';
import { installWindowStub, mockFm } from './helpers.mjs';

const day = '2026-12-04';
const now = new Date(`${day}T10:00:00`);
const profile = { sex: 1, heightCm: 175, age: 30 };
const reportValues = {
  weightKg: 85.95, bmrKcal: 1699, visceralFatIndex: 11, bodyFatPercent: 28.4, fatMassKg: 24.4,
  waterPercent: 52.1, waterMassKg: 44.8, skeletalMuscleMassKg: 32.8, skeletalMusclePercent: 38.2,
  subcutaneousFatPercent: 20.3, subcutaneousFatMassKg: 17.4, musclePercent: 67.8, muscleMassKg: 58.3,
  proteinMassKg: 12.7, proteinPercent: 14.8, boneMassKg: 3.3, bonePercent: 3.8, fatFreeMassKg: 61.5
};
const report = parseBodyReportRecognition('[[body-report]]' + JSON.stringify({
  date: null, time: '07:22', reportSource: 'afu-welland', metrics: reportValues
})).reports[0];

test('完整报告保留 18 项原值，量与率分别记录，缺项和非法值不写入', async () => {
  assert.equal(report.date, '');
  assert.equal(report.metrics.skeletalMuscleMassKg, 32.8);
  const fm = mockFm();
  const saved = await saveBodyReport(fm, { ...report, date: day, metrics: { ...report.metrics, bmi: -1, future: 12 } }, now);
  assert.equal(saved.schemaVersion, BODY_MEASUREMENT_VERSION);
  assert.deepEqual(Object.fromEntries(Object.entries(saved.metrics).map(([key, observations]) => [key, observations.report])), reportValues);
  assert.equal(Object.keys(BODY_METRICS).length, 20);
  assert.equal(saved.metrics.impedanceOhm, undefined);
  assert.equal(saved.metrics.bmi, undefined);
  assert.equal(saved.metrics.future, undefined);
  const partial = await saveBodyReport(fm, { date: day, time: '09:00', weightKg: 85, metrics: { bodyFatPercent: 20, visceralFatIndex: 0 } }, now);
  assert.deepEqual(partial.metrics, { weightKg: { report: 85 }, visceralFatIndex: { report: 0 }, bodyFatPercent: { report: 20 } });
});

test('同次报告和蓝牙有不同读数时都保留，后续体成分对比只配同一口径', async () => {
  const fm = mockFm();
  const sync = (date, deviceId, method, composition) => {
    const at = new Date(`${date}T07:22:19`);
    return recordBodyMeasurement(fm, { deviceId, algorithm: method, timestamp: at.getTime() / 1000,
      weightKg: 85.97, bodyFatPercent: 26, composition }, profile, at);
  };
  await sync('2026-12-01', 'scale-1', 'method-1', { skeletalMusclePercent: 36 });
  await sync('2026-12-02', 'scale-2', 'method-1', { skeletalMusclePercent: 33 });
  await sync('2026-12-03', 'scale-1', 'method-2', { skeletalMusclePercent: 34 });
  await sync(day, 'scale-1', 'method-1', { skeletalMusclePercent: 37 });
  const merged = await saveBodyReport(fm, { ...report, date: day }, now);
  const rows = readBodyMeasurements(await fm.readFile(BODY_HISTORY_KEY));
  assert.equal(rows.length, 4);
  assert.deepEqual(merged.metrics.bodyFatPercent, { bluetooth: 26, report: 28.4 });
  assert.deepEqual(merged.metrics.skeletalMusclePercent, { bluetooth: 37, report: 38.2 });
  assert.deepEqual(compareBodyMetric(merged, rows[0], 'skeletalMusclePercent'), { value: 37, previous: 36, source: 'bluetooth' });
  assert.equal(compareBodyMetric(merged, rows[1], 'skeletalMusclePercent'), null);
  assert.equal(compareBodyMetric(merged, rows[2], 'skeletalMusclePercent'), null);
  assert.equal(compareBodyMetric(merged, rows[1], 'weightKg').value, 85.95);
  const body = await bodyAnalysisContext(fm, '2026-12-01', day, 'skeletalMusclePercent');
  assert.match(body, /38\.2% · 阿福/);
  assert.match(body, /可比读数 · 骨骼肌率 · 2026-12-01 36% → 2026-12-04 37%/);
});

test('旧版记录的日期、来源和 ID 能读取，新版本未知字段在后续保存后保留', async () => {
  const legacy = { id: 'legacy-id', date: '2026-11-29', weightKg: 85, bodyFat: 26, visceral: 11, source: 'report', bmrKcal: 1690, bmrSource: 'afu-welland' };
  const future = { id: 'future-id', date: '2026-12-01', schemaVersion: 3, source: 'report', extraInfo: { note: 'new' }, metrics: { weightKg: { report: 86 }, addedIndex: { report: 15 } } };
  const fm = mockFm({ [BODY_HISTORY_KEY]: JSON.stringify([legacy, future]) });
  const [old] = readBodyMeasurements(await fm.readFile(BODY_HISTORY_KEY));
  assert.deepEqual(old.metrics, { weightKg: { report: 85 }, visceralFatIndex: { report: 11 }, bodyFatPercent: { report: 26 }, bmrKcal: { report: 1690 } });
  await saveBodyReport(fm, { ...report, date: day }, now);
  const saved = JSON.parse(await fm.readFile(BODY_HISTORY_KEY));
  assert.deepEqual(saved[0], old);
  assert.deepEqual(saved[1], future);
  const stats = new StatsManager(fm);
  const exercise = { getRecentRecords: async () => [] };
  const data = await loadHealthData(stats, exercise, fm, day);
  const card = buildHealthFeed(data).find(item => item.kind === 'body' && item.date === day);
  assert.ok(card.evidence.some(line => line.includes('皮下脂肪量 17.4 kg')));
  const oldCard = await resolveHealthReference({ kind: 'body', date: old.date, measurementId: old.id }, { stats, exercise, fm, today: day });
  assert.equal(oldCard.reference.measurementId, old.id);
});

test('只读查询与本地周报都能使用体脂报告记录，周报可仅有身体指标', async () => {
  installWindowStub();
  const fm = mockFm();
  await saveBodyReport(fm, { ...report, date: day }, now);
  const insight = await new AutoDream(fm, null, null).generateWeeklyReport(day);
  assert.match(await fm.readFile(insight.path), /## 身体指标记录[\s\S]*脂肪量 24\.4 kg/);
  const llm = new LLMService(fm, null, null);
  const call = { id: 'metrics', function: { name: 'read_body_measurements', arguments: JSON.stringify({ start_date: day, metric: 'waterMassKg' }) } };
  const { content } = await llm.executeTool(call, { currentDate: day, healthReview: {} });
  assert.match(content, /体水分量 44\.8 kg/);
  assert.doesNotMatch(content, /体水分率|脂肪量/);
});
