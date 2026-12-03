// exercise-library.test.js — 动作库检索/工具结果/卡片模型测试（v3.31.0）
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { ExerciseLibrary } from '../js/exercise-library.js';

// ===== 数据完整性 =====

describe('数据完整性', () => {
  test('动作库非空且字段齐全', () => {
    assert.ok(ExerciseLibrary.DATA.length > 800);
    for (const e of ExerciseLibrary.DATA) {
      assert.equal(typeof e.id, 'string');
      assert.equal(typeof e.name, 'string');
      assert.ok(Array.isArray(e.instructions));
    }
  });

  test('id 无重复', () => {
    const ids = new Set(ExerciseLibrary.DATA.map(e => e.id));
    assert.equal(ids.size, ExerciseLibrary.DATA.length);
  });
});

// ===== getById =====

describe('getById', () => {
  test('已知 id 返回完整条目', () => {
    const e = ExerciseLibrary.getById('Dumbbell_Alternate_Bicep_Curl');
    assert.ok(e);
    assert.equal(e.name, 'Dumbbell Alternate Bicep Curl');
    assert.equal(e.equipment, 'dumbbell');
    assert.ok(e.instructions.length > 0);
  });

  test('未知 id / 空 id 返回 null', () => {
    assert.equal(ExerciseLibrary.getById('Not_Exist_Xyz'), null);
    assert.equal(ExerciseLibrary.getById(''), null);
    assert.equal(ExerciseLibrary.getById(null), null);
  });
});

// ===== search =====

describe('search', () => {
  test('英文关键词检索：squat 命中深蹲类动作', () => {
    const r = ExerciseLibrary.search({ query: 'squat' });
    assert.ok(r.length > 0);
    assert.ok(r.length <= 5); // 默认 limit 5
    assert.ok(r.some(e => e.name.toLowerCase().includes('squat')));
  });

  test('中文别名检索：深蹲 → squat', () => {
    const r = ExerciseLibrary.search({ query: '深蹲' });
    assert.ok(r.length > 0);
    assert.equal(r[0].id, 'Barbell_Squat');
    assert.equal(ExerciseLibrary.toCardModel(r[0].id).displayName, '杠铃深蹲');
  });

  test('中文器械别名：哑铃弯举', () => {
    const r = ExerciseLibrary.search({ query: '哑铃弯举' });
    assert.ok(r.length > 0);
    assert.ok(r.some(e => e.name.toLowerCase().includes('curl')));
  });

  test('肌肉筛选：chest 结果均含胸部', () => {
    const r = ExerciseLibrary.search({ muscle: 'chest', limit: 8 });
    assert.ok(r.length > 0);
    for (const e of r) {
      assert.ok(e.primaryMuscles.includes('chest') || e.secondaryMuscles.includes('chest'));
    }
  });

  test('中文肌肉筛选：胸部', () => {
    const r = ExerciseLibrary.search({ muscle: '胸部', limit: 8 });
    assert.ok(r.length > 0);
    for (const e of r) {
      assert.ok(e.primaryMuscles.includes('chest') || e.secondaryMuscles.includes('chest'));
    }
  });

  test('器械筛选：dumbbell / 哑铃', () => {
    for (const eq of ['dumbbell', '哑铃']) {
      const r = ExerciseLibrary.search({ equipment: eq, limit: 8 });
      assert.ok(r.length > 0);
      for (const e of r) assert.equal(e.equipment, 'dumbbell');
    }
  });

  test('难度筛选：beginner', () => {
    const r = ExerciseLibrary.search({ query: 'press', level: 'beginner', limit: 8 });
    assert.ok(r.length > 0);
    for (const e of r) assert.equal(e.level, 'beginner');
  });

  test('组合筛选：哑铃 + 二头', () => {
    const r = ExerciseLibrary.search({ equipment: 'dumbbell', muscle: 'biceps', limit: 8 });
    assert.ok(r.length > 0);
    for (const e of r) {
      assert.equal(e.equipment, 'dumbbell');
      assert.ok(e.primaryMuscles.includes('biceps') || e.secondaryMuscles.includes('biceps'));
    }
  });

  test('复数兜底：squats 也能命中 squat', () => {
    const r = ExerciseLibrary.search({ query: 'squats' });
    assert.ok(r.length > 0);
    assert.ok(r.some(e => e.name.toLowerCase().includes('squat')));
  });

  test('limit 钳制：最大 8', () => {
    const r = ExerciseLibrary.search({ query: 'press', limit: 99 });
    assert.ok(r.length <= 8);
  });

  test('无结果查询返回空数组', () => {
    const r = ExerciseLibrary.search({ query: 'zzzz不存在的东西qqqq' });
    assert.deepEqual(r, []);
  });
});

// ===== 工具结果 =====

describe('toolSearchResult', () => {
  test('返回紧凑列表：id/name/双语器械/肌肉/难度 + hint', () => {
    const r = ExerciseLibrary.toolSearchResult({ query: 'dumbbell curl' });
    assert.ok(r.total > 0);
    assert.ok(Array.isArray(r.matches));
    const m = r.matches[0];
    assert.ok(m.id && m.name);
    assert.ok(m.equipment.includes('哑铃') || m.equipment.includes('杠铃'));
    assert.ok(typeof r.hint === 'string' && r.hint.includes('[[exercise:'));
    // 紧凑：不含完整步骤
    assert.equal(m.instructions, undefined);
  });

  test('id 查询走详情', () => {
    const r = ExerciseLibrary.toolDetailResult('Dumbbell_Alternate_Bicep_Curl');
    assert.equal(r.id, 'Dumbbell_Alternate_Bicep_Curl');
    assert.ok(Array.isArray(r.instructions) && r.instructions.length > 0);
    assert.ok(r.equipment.includes('哑铃'));
    assert.ok(r.primaryMuscles.some(m => m.includes('肱二头肌')));
    assert.ok(r.hint.includes('[[exercise:Dumbbell_Alternate_Bicep_Curl]]'));
  });

  test('未知 id 详情返回 error 提示', () => {
    const r = ExerciseLibrary.toolDetailResult('Not_Exist_Xyz');
    assert.ok(r.error);
    assert.ok(r.error.includes('Not_Exist_Xyz'));
  });
});

// ===== 卡片模型 =====

describe('toCardModel', () => {
  test('已知 id 返回中文化卡片模型 + 双帧路径', () => {
    const m = ExerciseLibrary.toCardModel('Dumbbell_Alternate_Bicep_Curl');
    assert.ok(m);
    assert.equal(m.name, 'Dumbbell Alternate Bicep Curl');
    assert.equal(m.equipmentZh, '哑铃');
    assert.ok(m.musclesZh.includes('肱二头肌'));
    assert.equal(m.levelZh, '新手');
    assert.deepEqual(m.frames, [
      'images/exercises/Dumbbell_Alternate_Bicep_Curl.0.webp',
      'images/exercises/Dumbbell_Alternate_Bicep_Curl.1.webp'
    ]);
    assert.ok(m.instructions.length > 0);
  });

  test('无器械动作显示无需器械', () => {
    const bodyweight = ExerciseLibrary.DATA.find(e => e.equipment === 'body only');
    const m = ExerciseLibrary.toCardModel(bodyweight.id);
    assert.equal(m.equipmentZh, '自重');
  });

  test('未知 id 返回 null（前端不渲染卡片）', () => {
    assert.equal(ExerciseLibrary.toCardModel('Not_Exist_Xyz'), null);
  });
});
