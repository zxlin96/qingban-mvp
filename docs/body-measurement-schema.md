# 称重记录数据格式

`.meta/body-measurements.json` 保存称重记录数组。每条记录带有 `schemaVersion`，当前版本为 `2`。旧记录在读取时转换，首次写入称重历史时保存转换后的结构，记录 ID 保持稳定。

```json
{
  "schemaVersion": 2,
  "id": "example-weigh-in",
  "date": "2026-12-04",
  "measuredAt": "2026-12-03T23:22:00.000Z",
  "source": "bluetooth",
  "deviceKey": "opaque-device-key",
  "methodKey": "scale-method/profile",
  "report": { "id": "example-report", "source": "afu-welland", "name": "阿福 · 沃莱体脂报告" },
  "metrics": {
    "weightKg": { "bluetooth": 85.97, "report": 85.95 },
    "bmrKcal": { "report": 1699 },
    "bodyFatPercent": { "report": 28.4 },
    "skeletalMuscleMassKg": { "report": 32.8 },
    "skeletalMusclePercent": { "report": 38.2 }
  }
}
```

- `date` 表示记账日。`measuredAt` 保存带时区语义的时间。只有日期时，`measuredAt` 为 `null`。
- 指标键和标准单位定义在 [指标表](../js/body-metrics-schema.js)。每个指标按来源保存数值。缺少的指标或来源键省略，`0` 表示明确读到的零值。
- 体重按 kg 作跨秤比较。依赖算法的指标用来源、设备和算法一起判断可比性。来源名称可以用于回看，有独立设备和算法证据时才能计算这类指标的差值。
- 新增字段时在指标表登记含义和单位，提高新记录的 `schemaVersion`。自 v2 起兼容新增指标。现有读取器使用已识别字段，保存时保留未知扩展字段。结构发生变化时提供独立的迁移规则。
