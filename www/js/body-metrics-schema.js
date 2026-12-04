export const BODY_MEASUREMENT_VERSION = 2;

// 机器键和单位一经发布保持稳定。新增字段时更新版本并保留旧读数。
export const BODY_METRICS = Object.freeze({
  weightKg: { label: '体重', unit: 'kg', min: 0.01, max: 500, acrossScales: true },
  bmrKcal: { label: '基础代谢', unit: '千卡/天', min: 500, max: 4500 },
  visceralFatIndex: { label: '内脏脂肪等级', unit: '级', max: 100, aliases: ['内脏脂肪指数'] },
  bodyFatPercent: { label: '体脂率', unit: '%', max: 100 },
  fatMassKg: { label: '脂肪量', unit: 'kg', max: 500 },
  waterPercent: { label: '体水分率', unit: '%', max: 100, aliases: ['体水分率', '体水分占比'] },
  waterMassKg: { label: '体水分量', unit: 'kg', max: 500 },
  skeletalMuscleMassKg: { label: '骨骼肌量', unit: 'kg', max: 500 },
  skeletalMusclePercent: { label: '骨骼肌率', unit: '%', max: 100 },
  subcutaneousFatPercent: { label: '皮下脂肪率', unit: '%', max: 100 },
  subcutaneousFatMassKg: { label: '皮下脂肪量', unit: 'kg', max: 500 },
  musclePercent: { label: '肌肉率', unit: '%', max: 100 },
  muscleMassKg: { label: '肌肉量', unit: 'kg', max: 500 },
  proteinMassKg: { label: '蛋白质量', unit: 'kg', max: 500, aliases: ['蛋白量含量', '蛋白含量'] },
  proteinPercent: { label: '蛋白质占比', unit: '%', max: 100, aliases: ['蛋白量占比', '蛋白质率'] },
  boneMassKg: { label: '骨量', unit: 'kg', max: 500 },
  bonePercent: { label: '骨量占比', unit: '%', max: 100 },
  fatFreeMassKg: { label: '去脂体重', unit: 'kg', max: 500 },
  bmi: { label: 'BMI', unit: '', min: 1, max: 150 },
  impedanceOhm: { label: '阻抗', unit: 'Ω', min: 1, max: 5000 }
});

export const BODY_METRIC_SOURCES = ['report', 'bluetooth', 'legacy'];

export function isBodyMetricValue(key, value) {
  const definition = Object.hasOwn(BODY_METRICS, key) ? BODY_METRICS[key] : null;
  return Boolean(definition && Number.isFinite(value) && value >= (definition.min ?? 0) && value <= definition.max);
}

export function pickBodyMetricValues(values) {
  return Object.fromEntries(Object.keys(BODY_METRICS).filter(key => isBodyMetricValue(key, values?.[key])).map(key => [key, values[key]]));
}

export function bodyMetricText(key, value) {
  const { unit } = BODY_METRICS[key];
  return unit ? `${value}${unit === '%' || unit === '级' ? '' : ' '}${unit}` : String(value);
}
