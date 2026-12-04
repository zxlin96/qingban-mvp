import { snapshotSignature } from './daily-memory.js';
import { StatsManager } from './stats-manager.js';

export const BODY_HISTORY_KEY = '.meta/body-measurements.json';
export const BODY_METRICS_KEY = 'BODY_METRICS.md';
const valid = value => Number.isFinite(value) && value >= 0;
const datePattern = /^\d{4}-\d{2}-\d{2}$/;

export async function makeBodyMeasurement(measurement, profile, now) {
  if (!measurement.deviceId || !measurement.algorithm || !valid(measurement.weightKg) || measurement.weightKg === 0) return null;
  const measuredAt = measurement.timestamp > 0 ? new Date(measurement.timestamp * 1000) : now;
  if (!Number.isFinite(measuredAt.getTime())) return null;
  const day = new Date(measuredAt);
  if (day.getHours() < 4) day.setDate(day.getDate() - 1);
  const date = [day.getFullYear(), day.getMonth() + 1, day.getDate()].map((part, i) => String(part).padStart(i ? 2 : 4, '0')).join('-');
  const deviceKey = (await snapshotSignature([measurement.deviceId])).slice(0, 24);
  const methodKey = [measurement.algorithm, profile.sex, profile.age, profile.heightCm].join('/');
  const time = measuredAt.toISOString();
  return {
    id: [deviceKey, time, measurement.weightKg].join(':'),
    deviceKey, methodKey, date, measuredAt: time, weightKg: measurement.weightKg,
    bodyFat: valid(measurement.bodyFatPercent) && measurement.bodyFatPercent <= 100 ? measurement.bodyFatPercent : null,
    visceral: valid(measurement.composition?.visceralFatIndex) ? measurement.composition.visceralFatIndex : null
  };
}

function readLegacyBody(md) {
  const latest = /(?:^|\n)## 最新数据[^\S\n]*\n([\s\S]*?)(?=\n#{1,2}\s|$)/.exec(md || '')?.[1] || '';
  const date = /日期\s*[:：]\s*(\d{4}-\d{2}-\d{2})/.exec(latest)?.[1];
  const bodyFat = Number(/体脂率\s*[:：]\s*(\d+(?:\.\d+)?)\s*%/.exec(latest)?.[1]);
  const visceral = Number(/内脏脂肪指数\s*[:：]\s*(\d+(?:\.\d+)?)/.exec(latest)?.[1]);
  if (!date || (!valid(bodyFat) && !valid(visceral))) return null;
  return { id: 'legacy:' + date, date, measuredAt: null, bodyFat: valid(bodyFat) && bodyFat <= 100 ? bodyFat : null,
    visceral: valid(visceral) ? visceral : null };
}

function parseHistory(raw) {
  if (!raw) return [];
  const rows = JSON.parse(raw);
  if (!Array.isArray(rows)) throw new Error('体成分历史格式无效');
  return rows.filter(row => typeof row?.id === 'string' && datePattern.test(row.date));
}

export function upsertBodyMeasurement(raw, originalMetrics, measurement) {
  const rows = parseHistory(raw);
  const legacy = rows.length ? null : readLegacyBody(originalMetrics);
  if (legacy) rows.push(legacy);
  const index = rows.findIndex(row => row.id === measurement.id);
  if (index < 0) rows.push(measurement);
  else rows[index] = { ...measurement, bodyFat: measurement.bodyFat ?? rows[index].bodyFat, visceral: measurement.visceral ?? rows[index].visceral };
  return JSON.stringify(rows);
}

export function readBodyMeasurements(raw, md) {
  const rows = parseHistory(raw);
  const legacy = readLegacyBody(md);
  if (!raw && legacy) rows.push(legacy);
  return rows;
}

const timestamp = row => row.measuredAt || row.date;
export const hasComposition = row => valid(row.visceral) || valid(row.bodyFat);

export function summarizeBodyMeasurement(rows, current) {
  if (!current || !hasComposition(current)) return null;
  const start = StatsManager._shiftDate(current.date, -28);
  const prior = rows.filter(row => timestamp(row) < timestamp(current))
    .sort((a, b) => timestamp(b).localeCompare(timestamp(a)));
  const comparable = current.deviceKey && current.methodKey ? prior.filter(row =>
    row.deviceKey === current.deviceKey && row.methodKey === current.methodKey) : [];
  const fields = ['visceral', 'bodyFat'].filter(key => valid(current[key]));
  const metric = fields.find(key => {
    const prev = comparable.find(row => valid(row[key]));
    return prev && prev[key] !== current[key];
  }) ?? fields[0];
  const previous = comparable.find(row => valid(row[metric]));
  // 每个历史记账日采用最后一笔，避免单日反复测量影响个人基线。
  const daily = new Map();
  for (const row of comparable) {
    if (row.date >= start && row.date < current.date && valid(row[metric]) && !daily.has(row.date)) daily.set(row.date, row[metric]);
  }
  const baseline = daily.size >= 3 ? StatsManager.median([...daily.values()]) : null;
  return {
    metric, value: current[metric], previous: previous ? { date: previous.date, time: previous.measuredAt, value: previous[metric] } : null,
    baseline, baselineDays: daily.size,
    otherReadings: prior.filter(row => row.date >= start && !comparable.includes(row) && valid(row[metric])).slice(0, 3)
      .map(row => ({ date: row.date, value: row[metric] }))
  };
}
