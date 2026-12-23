/**
 * 民俗小游戏判定与任务转移单测：
 *  - judgeTossHit / judgeRhythm 纯函数判定
 *  - QuestEngine 对 folkgame 步骤的推进（乱序不推进）
 *  - 旧进度（无 folkGames 字段）兼容读取
 */
import { describe, it, expect } from 'vitest';
import { judgeTossHit, runTossGame, judgeRhythm, judgeMemory, generatePattern, type TossConfig, type RhythmConfig, type MemoryConfig } from '../src/interactions/folkgame';
import { rhythmKeyOf, memoryColorOf } from '../src/ui/folkgame';
import { QuestEngine } from '../src/interactions/quests';
import type { QuestDef } from '../src/interactions/quests';
import { QUESTS } from '../src/data/quests';
import { loadProgress } from '../src/core/persistence';

const TOSS_CFG: TossConfig = { targetHits: 3, windowX: 0.9 };
const RHYTHM_CFG: RhythmConfig = { sequence: ['A', 'S', 'D', 'F'], windowMs: 260, beatMs: 620 };

describe('judgeTossHit 抛绣球单次判定', () => {
  it('球与框距离在窗口内算接住', () => {
    expect(judgeTossHit({ dropX: 1.0, basketX: 1.5 }, TOSS_CFG)).toBe(true);
  });
  it('超出窗口算没接住', () => {
    expect(judgeTossHit({ dropX: 1.0, basketX: 3.0 }, TOSS_CFG)).toBe(false);
  });
});

describe('runTossGame 抛绣球整局', () => {
  it('达标即完成', () => {
    const r = runTossGame([0, 0, 0], [0, 0, 0], TOSS_CFG);
    expect(r.done).toBe(true);
    expect(r.hits).toBe(3);
  });
  it('全部脱靶则失败', () => {
    const r = runTossGame([5, 5, 5, 5], [0, 0, 0, 0], TOSS_CFG);
    expect(r.failed).toBe(true);
    expect(r.done).toBe(false);
  });
});

describe('judgeRhythm 打扁担判定', () => {
  it('键序正确且拍点在容差内即通过', () => {
    const inputs = [
      { key: 'A', t: 0 },
      { key: 'S', t: 620 },
      { key: 'D', t: 1240 },
      { key: 'F', t: 1860 },
    ];
    const r = judgeRhythm(inputs, RHYTHM_CFG);
    expect(r.done).toBe(true);
    expect(r.correct).toBe(4);
  });
  it('首拍之后间隔超容差算失败', () => {
    const inputs = [
      { key: 'A', t: 0 },
      { key: 'S', t: 620 },
      { key: 'D', t: 3000 },
    ];
    const r = judgeRhythm(inputs, RHYTHM_CFG);
    expect(r.failed).toBe(true);
    expect(r.correct).toBe(2);
  });
  it('键序错误立刻失败', () => {
    const inputs = [
      { key: 'A', t: 0 },
      { key: 'D', t: 620 },
    ];
    const r = judgeRhythm(inputs, RHYTHM_CFG);
    expect(r.failed).toBe(true);
    expect(r.correct).toBe(1);
  });
});

describe('judgeMemory 织锦图案记忆判定', () => {
  const CFG: MemoryConfig = { rounds: [3, 4, 5], colors: 4 };

  it('generatePattern 长度与值域正确（rng 可注入）', () => {
    const seq = [0.1, 0.2, 0.3, 0.4];
    let i = 0;
    const p = generatePattern(4, 4, () => seq[i++]);
    // floor(0.1*4)=0, floor(0.2*4)=0, floor(0.3*4)=1, floor(0.4*4)=1
    expect(p).toEqual([0, 0, 1, 1]);
    // Math.random 默认：值域在 colors 内且长度正确
    const r = generatePattern(6, 4);
    expect(r).toHaveLength(6);
    expect(r.every((c) => c >= 0 && c < 4)).toBe(true);
    // 配置轮长与色数一致
    expect(CFG.rounds).toEqual([3, 4, 5]);
  });

  it('复述与纹样逐位比对：全对完成，错位即失败', () => {
    const pattern = [0, 2, 1, 3, 2];
    expect(judgeMemory([0, 2, 1, 3, 2], pattern)).toEqual({ correct: 5, done: true, failed: false });
    expect(judgeMemory([0, 2, 1], pattern)).toEqual({ correct: 3, done: false, failed: false });
    expect(judgeMemory([0, 9, 1], pattern)).toEqual({ correct: 1, done: false, failed: true });
    expect(judgeMemory([], pattern)).toEqual({ correct: 0, done: false, failed: false });
  });

  it('真实数据 four-seasons 收官步可推进（game-memory）', () => {
    const seasons = QUESTS['four-seasons'];
    const last = seasons.steps[seasons.steps.length - 1];
    expect(last).toMatchObject({ type: 'folkgame', target: 'game-memory', scene: 'market' });
    const p = blankProgress();
    p.questSteps['four-seasons'] = seasons.steps.length - 1;
    const q = new QuestEngine(p);
    q.report('four-seasons', seasons, 'folkgame', 'game-memory', 'market');
    expect(q.isCompleted('four-seasons')).toBe(true);
    expect(p.folkGames).toContain('game-memory');
  });
});

describe('QuestEngine folkgame 步骤推进', () => {
  const q: QuestDef = {
    id: 'market',
    title: '圩日集市的鼓点',
    steps: [
      { type: 'talk', target: 'npc-jiejie', hint: '' },
      { type: 'folkgame', target: 'game-toss', hint: '' },
      { type: 'folkgame', target: 'game-rhythm', hint: '' },
      { type: 'talk', target: 'npc-jiejie', hint: '' },
    ],
    reward: '',
  };

  it('按序完成小游戏与对话，乱序不推进', () => {
    const p = { ...blankProgress() };
    const engine = new QuestEngine(p);
    expect(engine.currentStepOf('market')).toBe(0);
    // 跳过第一步直接打游戏：不推进（第一步是 talk）
    engine.report('market', q, 'folkgame', 'game-toss');
    expect(engine.currentStepOf('market')).toBe(0);
    engine.report('market', q, 'talk', 'npc-jiejie');
    expect(engine.currentStepOf('market')).toBe(1);
    engine.report('market', q, 'folkgame', 'game-toss');
    expect(engine.currentStepOf('market')).toBe(2);
    expect(p.folkGames).toEqual(['game-toss']);
    engine.report('market', q, 'folkgame', 'game-rhythm');
    expect(engine.currentStepOf('market')).toBe(3);
    expect(p.folkGames).toEqual(['game-toss', 'game-rhythm']);
    engine.report('market', q, 'talk', 'npc-jiejie');
    expect(engine.isCompleted('market')).toBe(true);
  });
});

describe('旧进度兼容（无 folkGames 字段）', () => {
  it('旧档加载后 folkGames 缺省为空数组，其余字段完好', () => {
    const old = {
      soundOn: false,
      quality: 'low',
      checkins: ['checkin-x'],
      collected: ['food-a'],
      visited: ['npc-old'],
      performed: [],
      quests: { huaiyuan: true },
      questSteps: { huaiyuan: 5 },
    };
    const store = {
      getItem: (k: string) => (k === 'roaming-yizhou/progress/v1' ? JSON.stringify(old) : null),
      setItem: () => {},
      removeItem: () => {},
    };
    const saved = globalThis.localStorage;
    (globalThis as unknown as { localStorage: Storage }).localStorage = store;
    try {
      const p = loadProgress();
      expect(p.folkGames).toEqual([]);
      expect(p.checkins).toEqual(['checkin-x']);
      expect(p.quests).toEqual({ huaiyuan: true });
    } finally {
      (globalThis as unknown as { localStorage: Storage }).localStorage = saved;
    }
  });
});

describe('键盘配置映射（按钮与键盘判定共用配置）', () => {
  it('rhythmKeyOf：仅配置序列内键生效，大小写不敏感', () => {
    expect(rhythmKeyOf('a', ['A', 'S', 'D', 'F'])).toBe('A');
    expect(rhythmKeyOf('f', ['A', 'S', 'D', 'F'])).toBe('F');
    expect(rhythmKeyOf('g', ['A', 'S', 'D', 'F'])).toBe(null);
    expect(rhythmKeyOf('Shift', ['A', 'S', 'D', 'F'])).toBe(null);
  });

  it('memoryColorOf：1..N 映射为 0..N-1，越界/多字符返回 null', () => {
    expect(memoryColorOf('1', 4)).toBe(0);
    expect(memoryColorOf('4', 4)).toBe(3);
    expect(memoryColorOf('5', 4)).toBe(null);
    expect(memoryColorOf('0', 4)).toBe(null);
    expect(memoryColorOf('12', 4)).toBe(null);
    expect(memoryColorOf('a', 4)).toBe(null);
  });
});

function blankProgress() {
  return {
    soundOn: true,
    quality: 'high' as const,
    checkins: [],
    collected: [],
    visited: [],
    performed: [],
    folkGames: [],
    quests: {},
    questSteps: {},
  };
}