import { snapshotSignature } from './daily-memory.js';
import { moveDate } from './index-manager.js';
import {
  BODY_MEASUREMENT_VERSION, BODY_METRICS, BODY_METRIC_SOURCES, bodyMetricText, isBodyMetricValue, pickBodyMetricValues
} from './body-metrics-schema.js';

export const BODY_HISTORY_KEY = '.meta/body-measurements.json';
export const BODY_METRICS_KEY = 'BODY_METRICS.md';
const datePattern = /^\d{4}-\d{2}-\d{2}$/;
const timePattern = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const compositionKeys = Object.keys(BODY_METRICS).filter(key => !['weightKg', 'bmrKcal', 'bmi', 'impedanceOhm'].includes(key));
export const validBmr = value => isBodyMetricValue('bmrKcal', value);
function cleanReportName(value) {
  const name = typeof value === 'string' ? value.trim() : '';
  return /^[\p{L}\p{N} ·&+()（）.\-]{1,48}$/u.test(name) ? name : '';
}

export const bodyReportSource = (source, name) => cleanReportName(name) || (source === 'afu-welland' ? '阿福 · 沃莱体脂报告' : '体脂报告');

export function estimateRestingCalories(weightKg, heightCm, age, male) {
  return Math.round(10 * weightKg + 6.25 * heightCm - 5 * age + (male ? 5 : -161));
}

function asObservations(values, source) {
  return Object.fromEntries(Object.entries(pickBodyMetricValues(values)).map(([key, value]) => [key, { [source]: value }]));
}

function mergeObservations(current, incoming) {
  const merged = { ...current };
  for (const [key, observations] of Object.entries(incoming)) {
    merged[key] = { ...merged[key], ...observations };
  }
  return merged;
}

export function bodyMetricReadings(row, key) {
  const values = row?.metrics?.[key];
  return BODY_METRIC_SOURCES.filter(source => isBodyMetricValue(key, values?.[source]))
    .map(source => ({ source, value: values[source] }));
}

export const bodyMetricValue = (row, key) => bodyMetricReadings(row, key)[0]?.value ?? null;

export function bodyMetricSourceLabel(row, key, source) {
  if (source === 'report') return bodyReportSource(row.report?.source, row.report?.name);
  if (source === 'legacy') return '历史档案';
  return ['weightKg', 'impedanceOhm'].includes(key) ? '蓝牙称重' : '蓝牙同步估算';
}

export function bodyReadingRows(row, metric = null) {
  return Object.entries(BODY_METRICS).filter(([key]) => !metric || key === metric).flatMap(([key, { label }]) => bodyMetricReadings(row, key)
    .map(({ source, value }) => ({ label, source, displayed: bodyMetricText(key, source === 'bluetooth' ? Number(value.toFixed(2)) : value),
      sourceLabel: bodyMetricSourceLabel(row, key, source) })));
}

export function bodyReadingLines(row, metric = null) {
  return bodyReadingRows(row, metric).map(({ label, displayed, sourceLabel }) => `${label} ${displayed} · ${sourceLabel}`);
}

function localDate(date) {
  return [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((part, i) => String(part).padStart(i ? 2 : 4, '0')).join('-');
}

export async function makeBodyMeasurement(measurement, profile, now) {
  if (!measurement.deviceId || !measurement.algorithm || !isBodyMetricValue('weightKg', measurement.weightKg)) return null;
  const measuredAt = measurement.timestamp > 0 ? new Date(measurement.timestamp * 1000) : now;
  if (!Number.isFinite(measuredAt.getTime())) return null;
  const date = moveDate(localDate(measuredAt), measuredAt.getHours() < 4 ? -1 : 0);
  const deviceKey = (await snapshotSignature([measurement.deviceId])).slice(0, 24);
  const algorithm = [measurement.algorithm, measurement.composition?.model].filter(Boolean).join(':');
  const methodKey = [algorithm, profile.sex, profile.age, profile.heightCm].join('/');
  const time = measuredAt.toISOString();
  return {
    schemaVersion: BODY_MEASUREMENT_VERSION, source: 'bluetooth',
    id: [deviceKey, time, measurement.weightKg].join(':'), deviceKey, methodKey, date, measuredAt: time,
    metrics: asObservations({ ...measurement.composition, ...measurement }, 'bluetooth')
  };
}

function readLegacyBody(md) {
  const latest = /(?:^|\n)## 最新数据[^\S\n]*\n([\s\S]*?)(?=\n#{1,2}\s|$)/.exec(md || '')?.[1] || '';
  const date = /日期\s*[:：]\s*(\d{4}-\d{2}-\d{2})/.exec(latest)?.[1];
  if (!date) return null;
  const values = {};
  const units = { kg: ['kg', '公斤', '千克'], '千卡/天': ['kcal', '千卡', '大卡'], '%': ['%', '％'], 级: ['级'], Ω: ['Ω', '欧姆'] };
  for (const [key, { label, unit, aliases = [] }] of Object.entries(BODY_METRICS)) {
    const line = new RegExp('^\\s*(?:-\\s*)?(?:' + [label, ...aliases].join('|') + ')\\s*[:：]\\s*[~约]?\\s*(\\d+(?:\\.\\d+)?)(?:[ \\t]*(kcal|kg|公斤|千克|千卡|大卡|[%％]|级|Ω|欧姆))?', 'mi');
    const pair = line.exec(latest);
    const value = Number(pair?.[1]);
    if (isBodyMetricValue(key, value) && (!pair[2] || units[unit]?.includes(pair[2].toLowerCase()) || pair[2] === unit)) values[key] = value;
  }
  return compositionKeys.some(key => Object.hasOwn(values, key))
    ? { schemaVersion: BODY_MEASUREMENT_VERSION, source: 'legacy', id: 'legacy:' + date, date, measuredAt: null, metrics: asObservations(values, 'legacy') }
    : null;
}

function migrateBodyRecord(row) {
  // v2 起按来源存放读数。新增指标可递增版本，旧的指标集合仍可直接读取。
  if (row.schemaVersion >= 2) return row;
  const { weightKg, reportWeightKg, bmrKcal, bmrSource, bodyFat, visceral, reportId, ...rest } = row;
  const source = row.deviceKey ? 'bluetooth' : row.source === 'report' ? 'report' : 'legacy';
  const reported = source === 'report' || Boolean(reportId);
  const reportSource = bmrSource === 'afu-welland' ? 'afu-welland' : 'report';
  const metrics = asObservations({ weightKg, bodyFatPercent: bodyFat, visceralFatIndex: visceral }, source);
  const bmrChannel = ['afu-welland', 'report'].includes(bmrSource) ? 'report' : source;
  return { ...rest, schemaVersion: BODY_MEASUREMENT_VERSION, source,
    ...(reported && { report: { id: reportId || row.id, source: reportSource } }),
    metrics: mergeObservations(mergeObservations(metrics, asObservations({ weightKg: reportWeightKg }, 'report')),
      asObservations({ bmrKcal }, bmrChannel)) };
}

function parseHistory(raw) {
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('体成分历史格式无效');
  return rows.filter(row => typeof row?.id === 'string' && datePattern.test(row.date)).map(migrateBodyRecord);
}

function sameWeighIn(left, right) {
  const weightLeft = bodyMetricValue(left, 'weightKg');
  const weightRight = bodyMetricReadings(right, 'weightKg').find(reading => reading.source === 'bluetooth')?.value;
  return weightLeft !== null && weightRight !== undefined && Math.abs(weightLeft - weightRight) <= 0.05 + 1e-8
    && left.date === right.date && left.measuredAt && right.measuredAt
    && Math.abs(Date.parse(left.measuredAt) - Date.parse(right.measuredAt)) <= 120000;
}

function matchingScales(rows, report) {
  return rows.filter(row => row.deviceKey && sameWeighIn(report, row)
    && (!row.report || sameReportSource(report.report, row.report) && row.report.id === report.report.id));
}

function sameReportSource(left, right) {
  return left?.source === right?.source && (!left?.name || !right?.name || left.name === right.name);
}

function mergeSameRecord(current, incoming) {
  return { ...current, ...incoming, schemaVersion: Math.max(current.schemaVersion, incoming.schemaVersion),
    ...(incoming.report && { report: { ...current.report, ...incoming.report } }),
    metrics: mergeObservations(current.metrics, incoming.metrics ?? {}) };
}

function withReport(scale, report) {
  return { ...scale, report: { ...scale.report, ...report.report }, metrics: mergeObservations(scale.metrics, report.metrics ?? {}) };
}

export function upsertBodyMeasurement(raw, originalMetrics, measurement) {
  const rows = readBodyMeasurements(raw, originalMetrics);
  const index = rows.findIndex(row => row.id === measurement.id);
  if (index < 0) rows.push(measurement);
  else rows[index] = mergeSameRecord(rows[index], measurement);
  const reports = rows.filter(row => row.source === 'report' && sameWeighIn(row, measurement));
  if (reports.length === 1 && matchingScales(rows, reports[0]).length === 1) {
    const scale = rows.findIndex(row => row.id === measurement.id);
    rows[scale] = withReport(rows[scale], reports[0]);
    rows.splice(rows.indexOf(reports[0]), 1);
  }
  return JSON.stringify(rows);
}

export function parseBodyReportRecognition(recognition) {
  const reports = [];
  let hasBodyReport = false;
  const text = (recognition || '').split('\n').filter(line => {
    const marker = line.trim().match(/^\[\[body-report\]\]\s*(.*)$/i);
    if (!marker) return true;
    hasBodyReport = true;
    try {
      const item = JSON.parse(marker[1]);
      const values = pickBodyMetricValues({ weightKg: item.weightKg, bmrKcal: item.bmrKcal, ...item.metrics });
      if (values.weightKg !== undefined) {
        const { weightKg, bmrKcal = null, ...metrics } = values;
        const reportName = cleanReportName(item.reportName);
        reports.push({ weightKg, bmrKcal, ...(Object.keys(metrics).length && { metrics }), ...(reportName && { reportName }),
          date: moveDate(item.date, 0) || '', time: timePattern.test(item.time) ? item.time : '',
          reportSource: item.reportSource === 'afu-welland' ? 'afu-welland' : 'report' });
      }
    } catch { /* 无效候选由确认流程忽略 */ }
    return false;
  }).join('\n').trim();
  return { reports, text, hasBodyReport };
}

export async function saveBodyReport(fm, report, now = new Date()) {
  const { date, time, weightKg, bmrKcal, reportSource } = report;
  const local = new Date(date + 'T' + (time || '00:00') + ':00');
  if (!moveDate(date, 0) || date > localDate(now) || (time && (!timePattern.test(time) || local > now))
      || !isBodyMetricValue('weightKg', weightKg) || (bmrKcal != null && !validBmr(bmrKcal))) {
    throw new Error('请核对测量日期、时间、体重和基础代谢');
  }
  const ledgerDay = time && local.getHours() < 4 ? moveDate(date, -1) : date;
  const source = reportSource === 'afu-welland' ? 'afu-welland' : 'report';
  const name = cleanReportName(report.reportName);
  const previousId = ['report', date, time || '-', weightKg].join(':');
  const id = [previousId, source, name].join(':');
  const entry = { schemaVersion: BODY_MEASUREMENT_VERSION, source: 'report', id, date: ledgerDay,
    measuredAt: time ? local.toISOString() : null,
    report: { id, source, ...(name && { name }) },
    metrics: asObservations({ ...report.metrics, weightKg, bmrKcal }, 'report') };
  let saved;
  await fm.updateFiles([BODY_HISTORY_KEY, BODY_METRICS_KEY], current => {
    const rows = readBodyMeasurements(current[BODY_HISTORY_KEY], current[BODY_METRICS_KEY]);
    const exact = rows.findIndex(row => row.report?.id === id);
    const candidates = rows.filter(row => (row.report?.id === previousId || row.report?.id?.startsWith(previousId + ':'))
      && sameReportSource(row.report, entry.report));
    const existing = exact >= 0 ? exact : candidates.length === 1 ? rows.indexOf(candidates[0]) : -1;
    if (existing >= 0) entry.report.id = rows[existing].report.id;
    const scales = matchingScales(rows, entry);
    if (scales.length === 1) {
      const scale = rows.indexOf(scales[0]);
      saved = rows[scale] = withReport(scales[0], entry);
      if (existing >= 0 && existing !== scale) rows.splice(existing, 1);
    } else if (existing >= 0) {
      saved = rows[existing] = rows[existing].deviceKey ? withReport(rows[existing], entry) : mergeSameRecord(rows[existing], { ...entry, id: rows[existing].id });
    } else {
      saved = entry;
      rows.push(entry);
    }
    return { [BODY_HISTORY_KEY]: JSON.stringify(rows) };
  });
  return saved;
}

export function readBodyMeasurements(raw, md) {
  const rows = parseHistory(raw);
  const legacy = !rows.length && readLegacyBody(md);
  if (legacy) rows.push(legacy);
  return rows;
}

const timestamp = row => row.date + '/' + (row.measuredAt || '');
export const hasComposition = row => compositionKeys.some(key => bodyMetricValue(row, key) !== null);

function comparisonKey(row, key, source) {
  if (BODY_METRICS[key]?.acrossScales) return key;
  const origin = source === 'report' ? row.report : source === 'bluetooth' ? row : null;
  return origin?.deviceKey && origin.methodKey ? [source, origin.deviceKey, origin.methodKey].join('/') : null;
}

export function compareBodyMetric(current, previous, key) {
  const earlier = bodyMetricReadings(previous, key);
  for (const reading of bodyMetricReadings(current, key)) {
    const method = comparisonKey(current, key, reading.source);
    const match = method && earlier.find(item => comparisonKey(previous, key, item.source) === method);
    if (match) return { value: reading.value, previous: match.value, source: reading.source };
  }
  return null;
}

export function summarizeBodyMeasurement(rows, current) {
  if (!current || !hasComposition(current)) return null;
  const start = moveDate(current.date, -28);
  const prior = rows.filter(row => timestamp(row) < timestamp(current))
    .sort((a, b) => timestamp(b).localeCompare(timestamp(a)));
  const recorded = compositionKeys.filter(key => bodyMetricValue(current, key) !== null);
  const comparisons = recorded.map(key => ({ key, rows: prior.flatMap(row => {
    const pair = compareBodyMetric(current, row, key);
    return pair ? [{ row, pair }] : [];
  }) }));
  const metricComparison = comparisons.find(entry => entry.rows.length && Math.abs(entry.rows[0].pair.value - entry.rows[0].pair.previous) >= 0.1 - 1e-8)
    ?? comparisons.find(entry => entry.rows.length) ?? comparisons[0];
  const { key: metric, rows: pairs } = metricComparison;
  const latest = pairs[0];
  const value = latest?.pair.value ?? bodyMetricValue(current, metric);
  const daily = new Map();
  for (const { row, pair } of pairs) {
    if (row.date >= start && row.date < current.date && pair.source === latest.pair.source && !daily.has(row.date)) daily.set(row.date, pair.previous);
  }
  const values = [...daily.values()].sort((a, b) => a - b);
  const baseline = values.length >= 3 ? (values[Math.floor(values.length / 2)] + values[Math.ceil(values.length / 2) - 1]) / 2 : null;
  const comparableRows = new Set(pairs.map(item => item.row));
  return {
    metric, value, source: latest?.pair.source ?? bodyMetricReadings(current, metric)[0].source,
    previous: latest ? { date: latest.row.date, time: latest.row.measuredAt, value: latest.pair.previous } : null,
    baseline, baselineDays: daily.size,
    otherReadings: prior.filter(row => row.date >= start && !comparableRows.has(row) && bodyMetricValue(row, metric) !== null).slice(0, 3)
      .map(row => ({ date: row.date, value: bodyMetricValue(row, metric) }))
  };
}

export async function bodyAnalysisContext(fm, start, end, metric = null) {
  const [raw, md] = await Promise.all([fm.readFile(BODY_HISTORY_KEY).catch(() => null), fm.readFile(BODY_METRICS_KEY).catch(() => null)]);
  let rows;
  try { rows = readBodyMeasurements(raw, md); } catch { return ''; }
  const recent = rows.filter(row => row.date >= start && row.date <= end
    && (metric ? bodyMetricValue(row, metric) !== null : hasComposition(row) || bodyMetricValue(row, 'bmrKcal') !== null))
    .sort((a, b) => timestamp(b).localeCompare(timestamp(a)));
  if (!recent.length) return '';
  const lines = recent.slice(0, 3).map(row => row.date + '\n' + bodyReadingLines(row, metric).map(line => '- ' + line).join('\n'));
  const summary = metric ? null : summarizeBodyMeasurement(recent, recent[0]);
  const key = metric ?? summary?.metric;
  const comparable = key && recent.slice(1).map(row => ({ row, pair: compareBodyMetric(recent[0], row, key) })).find(item => item.pair);
  if (comparable) lines.push('可比读数 · ' + BODY_METRICS[key].label + ' · ' + comparable.row.date + ' '
    + bodyMetricText(key, comparable.pair.previous) + ' → ' + recent[0].date + ' ' + bodyMetricText(key, comparable.pair.value));
  return lines.join('\n\n');
}
