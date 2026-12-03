// exercise-library.js
// 健身动作库检索模块（v3.31.0）— 数据来自 free-exercise-db（876 个动作，公共领域）
// 用途：
//   1. exercise_guide 工具：search() 检索 / getById() 取完整步骤（AI 给运动建议前先查库）
//   2. 聊天动作卡片：toCardModel() 输出中文化卡片模型（器械/肌肉/难度 + 动画帧图路径）
// 说明：库为英文原始数据，枚举值（器械/肌肉/难度等）在此中文化；
//       动作步骤保持英文原文，由 AI 在回复中用中文讲解（见 file-manager.js 人设）

import { EXERCISE_LIBRARY_DATA } from './exercise-library-data.js';

// ===== 枚举中文化 =====
const EQUIPMENT_ZH = {
  'barbell': '杠铃', 'dumbbell': '哑铃', 'cable': '绳索拉力器', 'machine': '固定器械',
  'body only': '自重', 'bands': '弹力带', 'kettlebells': '壶铃', 'medicine ball': '药球',
  'exercise ball': '瑜伽球', 'foam roll': '泡沫轴', 'e-z curl bar': '曲杆杠铃', 'other': '其他器械'
};
const MUSCLE_ZH = {
  'abdominals': '腹部', 'abductors': '髋外展肌', 'adductors': '髋内收肌', 'biceps': '肱二头肌',
  'calves': '小腿', 'chest': '胸部', 'forearms': '前臂', 'glutes': '臀部', 'hamstrings': '腿后侧(腘绳肌)',
  'lats': '背阔肌', 'lower back': '下背', 'middle back': '背部', 'neck': '颈部',
  'quadriceps': '大腿前侧(股四头肌)', 'shoulders': '肩部', 'traps': '斜方肌', 'triceps': '肱三头肌'
};
const LEVEL_ZH = { 'beginner': '新手', 'intermediate': '进阶', 'expert': '高阶' };
const CATEGORY_ZH = {
  'strength': '力量', 'stretching': '拉伸', 'plyometrics': '爆发力', 'strongman': '大力士',
  'powerlifting': '力量举', 'cardio': '有氧', 'olympic weightlifting': '举重'
};
const FORCE_ZH = { 'push': '推', 'pull': '拉', 'static': '静态' };
const MECHANIC_ZH = { 'compound': '复合动作', 'isolation': '孤立动作' };

const COMMON_ACTION_NAMES = {
  Barbell_Squat: ['杠铃深蹲', '深蹲'],
  Bodyweight_Squat: ['徒手深蹲', '自重深蹲'],
  'Barbell_Bench_Press_-_Medium_Grip': ['杠铃卧推', '卧推'],
  Barbell_Deadlift: ['杠铃硬拉', '硬拉'],
  Leg_Press: ['腿举'],
  Pushups: ['俯卧撑'],
  Pullups: ['引体向上', '引体'],
  Wide_Grip_Lat_Pulldown: ['宽握高位下拉', '高位下拉'],
  Seated_Cable_Rows: ['坐姿绳索划船', '坐姿划船'],
  Side_Lateral_Raise: ['哑铃侧平举', '侧平举']
};

// ===== 中文别名 → 英文检索词（用户/AI 用中文查询时映射）=====
const ZH_ALIASES = {
  '深蹲': ['squat'], '徒手深蹲': ['bodyweight squat', 'squat'], '卧推': ['bench press'],
  '硬拉': ['deadlift'], '划船': ['row'], '引体向上': ['pull up', 'chin up'], '引体': ['pull up'],
  '俯卧撑': ['push up', 'pushup'], '卷腹': ['crunch'], '仰卧起坐': ['sit up', 'situp'],
  '平板支撑': ['plank'], '臀桥': ['glute bridge', 'bridge'], '弓步': ['lunge'], '箭步蹲': ['lunge'],
  '腿举': ['leg press'], '弯举': ['curl'], '臂屈伸': ['dip', 'triceps extension'],
  '肩推': ['shoulder press'], '推举': ['press'], '侧平举': ['lateral raise'],
  '飞鸟': ['fly'], '夹胸': ['fly'], '高位下拉': ['lat pulldown', 'pulldown'], '下拉': ['pulldown'],
  '坐姿划船': ['seated row'], '腿弯举': ['leg curl'], '腿屈伸': ['leg extension'],
  '提踵': ['calf raise'], '小腿': ['calf', 'calves'], '波比跳': ['burpee'], '波比': ['burpee'],
  '开合跳': ['jumping jack'], '跳绳': ['jump rope'], '登山跑': ['mountain climber'],
  '跑步': ['running', 'jogging'], '慢跑': ['jogging'], '快走': ['walking'], '骑行': ['cycling'],
  '游泳': ['swimming'], '瑜伽': ['yoga'], '拉伸': ['stretch'], '有氧': ['cardio'], '力量': ['strength'],
  '胸肌': ['chest'], '胸部': ['chest'], '背阔肌': ['lats'], '背部': ['back'], '肩膀': ['shoulder'],
  '肩部': ['shoulder'], '三角肌': ['shoulder'], '斜方肌': ['traps'], '腹肌': ['abdominals', 'ab'],
  '核心': ['abdominals', 'core'], '臀部': ['glutes'], '翘臀': ['glutes'], '大腿': ['quadriceps', 'hamstrings'],
  '股四头肌': ['quadriceps'], '腘绳肌': ['hamstrings'], '二头肌': ['biceps'], '三头肌': ['triceps'],
  '前臂': ['forearms'], '下背': ['lower back'], '哑铃': ['dumbbell'], '杠铃': ['barbell'],
  '壶铃': ['kettlebell'], '弹力带': ['band'], '固定器械': ['machine'], '自重': ['body only'],
  '瑜伽球': ['exercise ball'], '药球': ['medicine ball'], '泡沫轴': ['foam roll']
};

function _eqZh(eq) { return eq == null ? '无需器械' : (EQUIPMENT_ZH[eq] || eq); }
function _muscleZh(m) { return MUSCLE_ZH[m] || m; }
function _bilingual(zh, en) { return en ? `${zh} (${en})` : zh; }

// 中文/英文输入统一归一为英文枚举值（在 map 的 key/value 两侧查找）
function _toEn(map, value) {
  if (!value) return null;
  const v = String(value).trim().toLowerCase();
  if (map[v]) return v; // 已是英文 key
  for (const [en, zh] of Object.entries(map)) {
    if (zh.toLowerCase() === v) return en;
  }
  return v; // 原样返回（可能是库里其他写法）
}

export class ExerciseLibrary {
  static DATA = EXERCISE_LIBRARY_DATA;

  static getById(id) {
    if (!id) return null;
    return ExerciseLibrary.DATA.find(e => e.id === id) || null;
  }

  // 检索：query 关键词（中英文）+ muscle/equipment/level/category 筛选
  // 返回按相关度排序的条目数组（完整条目，调用方自行裁剪）
  static search({ query, muscle, equipment, level, category, limit = 5 } = {}) {
    const max = Math.max(1, Math.min(8, Number(limit) || 5));
    const filterMuscle = _toEn(MUSCLE_ZH, muscle);
    const filterEq = equipment ? _toEn(EQUIPMENT_ZH, equipment) : null;
    const filterLevel = _toEn(LEVEL_ZH, level);
    const filterCat = _toEn(CATEGORY_ZH, category);

    // 关键词展开：原始小写词 + 中文别名映射词
    let terms = [];
    const q = (query || '').trim().toLowerCase();
    if (q) {
      terms.push(q);
      for (const [zh, ens] of Object.entries(ZH_ALIASES)) {
        if (q.includes(zh.toLowerCase())) terms.push(...ens);
      }
      // 英文查询按空格拆词（"dumbbell curl" → 两个词分别命中）
      if (/^[a-z0-9\s-]+$/.test(q) && q.includes(' ')) terms.push(...q.split(/\s+/));
    }
    terms = [...new Set(terms.filter(Boolean))];

    const scored = [];
    for (const e of ExerciseLibrary.DATA) {
      // 筛选条件
      if (filterMuscle && !(e.primaryMuscles.includes(filterMuscle) || e.secondaryMuscles.includes(filterMuscle))) continue;
      if (filterEq && (e.equipment || 'none') !== (filterEq === 'none' ? null : filterEq)) {
        if (!(filterEq === 'none' && e.equipment == null)) continue;
      }
      if (filterLevel && e.level !== filterLevel) continue;
      if (filterCat && e.category !== filterCat) continue;

      let score = COMMON_ACTION_NAMES[e.id]?.includes(q) ? 20 : 0;
      if (terms.length === 0) {
        score = 1; // 纯筛选模式
      } else {
        const name = e.name.toLowerCase();
        for (const t of terms) {
          if (name.includes(t)) score += name.startsWith(t) ? 4 : 3;
          if (e.primaryMuscles.some(m => m.includes(t))) score += 2;
          if ((e.equipment || '').includes(t)) score += 2;
          if (e.secondaryMuscles.some(m => m.includes(t))) score += 1;
          if ((e.category || '').includes(t)) score += 1;
        }
      }
      if (score > 0) scored.push([score, e]);
    }

    // 复数兜底：如 "squats" 无结果 → 试 "squat"（单复数相同则不再递归，避免死循环）
    if (scored.length === 0 && terms.length > 0) {
      const singular = terms.map(t => t.endsWith('s') ? t.slice(0, -1) : t).join(' ');
      if (singular !== q) {
        return ExerciseLibrary.search({ query: singular, muscle, equipment, level, category, limit });
      }
      return [];
    }

    scored.sort((a, b) => b[0] - a[0] || a[1].name.localeCompare(b[1].name));
    return scored.slice(0, max).map(([, e]) => e);
  }

  // ===== exercise_guide 工具结果 =====

  // 检索模式：紧凑列表（控制 token），值中英双语方便 AI 用中文回复
  static toolSearchResult(args = {}) {
    const matches = ExerciseLibrary.search(args);
    return {
      total: matches.length,
      matches: matches.map(e => ({
        id: e.id,
        name: e.name,
        equipment: _bilingual(_eqZh(e.equipment), e.equipment),
        primaryMuscles: e.primaryMuscles.map(m => _bilingual(_muscleZh(m), m)),
        level: _bilingual(LEVEL_ZH[e.level] || e.level, e.level),
        category: _bilingual(CATEGORY_ZH[e.category] || e.category, e.category)
      })),
      hint: '选定要推荐的动作后，用 id 再查一次获取完整步骤；回复时在动作讲解处单独成行插入 [[exercise:动作id]] 渲染动作卡片，并用中文讲清步骤要领'
    };
  }

  // 详情模式：完整步骤（英文原文，AI 需翻译讲解）
  static toolDetailResult(id) {
    const e = ExerciseLibrary.getById(id);
    if (!e) return { error: `动作库中没有 id 为 "${id}" 的动作，请用 query 重新检索`, id };
    return {
      id: e.id,
      name: e.name,
      equipment: _bilingual(_eqZh(e.equipment), e.equipment),
      primaryMuscles: e.primaryMuscles.map(m => _bilingual(_muscleZh(m), m)),
      secondaryMuscles: e.secondaryMuscles.map(m => _bilingual(_muscleZh(m), m)),
      level: _bilingual(LEVEL_ZH[e.level] || e.level, e.level),
      category: _bilingual(CATEGORY_ZH[e.category] || e.category, e.category),
      force: _bilingual(FORCE_ZH[e.force] || e.force, e.force),
      mechanic: _bilingual(MECHANIC_ZH[e.mechanic] || e.mechanic, e.mechanic),
      instructions: e.instructions,
      hint: `回复时用中文分步讲解要领（结合用户水平给组数/次数建议），并在讲解处单独成行插入 [[exercise:${e.id}]] 渲染动作卡片（含动画演示）`
    };
  }

  // ===== 前端动作卡片模型（中文化 + 动画帧路径）=====
  static toCardModel(id) {
    const e = ExerciseLibrary.getById(id);
    if (!e) return null;
    return {
      id: e.id,
      name: e.name,
      displayName: COMMON_ACTION_NAMES[e.id]?.[0] || e.name,
      equipmentZh: _eqZh(e.equipment),
      musclesZh: e.primaryMuscles.map(_muscleZh),
      levelZh: LEVEL_ZH[e.level] || e.level || '',
      categoryZh: CATEGORY_ZH[e.category] || e.category || '',
      instructions: e.instructions,
      frames: [`images/exercises/${e.id}.0.webp`, `images/exercises/${e.id}.1.webp`]
    };
  }
}
