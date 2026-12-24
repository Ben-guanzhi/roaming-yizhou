/**
 * 任务链路端到端回归：真实场景实例 → 真实策略 → dispatchInteractResult → 任务推进。
 *
 * 背景：longji 场景曾注册了 `npc-terraces` / `stage` / 打卡点，但 DIALOGS 里既没有
 * `npc-terraces` 台词也没有 `stage_longji` 对答，策略 handler 返回 undefined，
 * 交互点触发后什么都不发生；打卡分支同样没有上报 `checkin` 步骤。两类缺陷在
 * 「直调 QuestEngine.report」的旧测试里全是恒真通过。
 *
 * 本用例走生产同一条路径（含 dispatch 里的打卡上报），因此：
 * - 删掉 DIALOGS 条目 → npc 交互无结果 → 断言失败
 * - 删掉 dispatch 里的 checkin 上报 → 打卡不推进 → 断言失败
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { SipailouScene } from '../src/scenes/sipailou';
import { HuaiyuanScene } from '../src/scenes/huaiyuan';
import { XiajianScene } from '../src/scenes/xiajian';
import { MarketScene } from '../src/scenes/market';
import { LongjiScene } from '../src/scenes/longji';
import type { SceneModule } from '../src/core/sceneManager';
import type { Collider, InteractDef } from '../src/core/types';
import type { InteractResult } from '../src/interactions/registry';
import { QuestEngine } from '../src/interactions/quests';
import { QUESTS } from '../src/data/quests';
import { DIALOGS, COLLECT_INFO } from '../src/data/npc';
import type { DialogData } from '../src/data/npc';
import { defaultProgress, type ProgressData } from '../src/core/persistence';
import { dispatchInteractResult, type InteractEnvironment, type QuestAdvance } from '../src/interactions/dispatch';

// 建几何时用 document.createElement('canvas')（水面纹理）：node 环境补最小 stub。
beforeAll(() => {
  if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
    const noop = () => {};
    const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
    };
  }
});

interface Harness {
  scene: SceneModule;
  colliders: Collider[];
  spawn: { x: number; z: number };
  defs: readonly InteractDef[];
}

function buildScene(make: () => SceneModule): Harness {
  const scene = make();
  const spawn = { x: 0, z: 0 };
  const colliders: Collider[] = [];
  scene.create({
    scene: scene.scene,
    player: {
      teleport: (x: number, z: number) => { spawn.x = x; spawn.z = z; },
      clearColliders: () => { colliders.length = 0; },
      clearWorldBounds: () => {},
      setWorldBounds: () => {},
      setWorldBoundaryColliders: () => {},
      addCollider: (c: Collider) => { colliders.push(c); },
      leaveRaft: () => {},
      boardRaft: () => {},
      isOnRaft: false,
      position: { x: 0, y: 0, z: 0 },
    },
    hud: { showQuestDone: () => {} },
  } as never);
  return { scene, colliders, spawn, defs: scene.interactions.defsOf() };
}

/** 按 id 触发一次真实交互（与 main.runInteract 同路径：registry.trigger → handler）。 */
function trigger(h: Harness, id: string): InteractResult {
  const def = h.defs.find((d) => d.id === id);
  expect(def, `场景 ${h.scene.sceneKey} 未注册交互点 ${id}`).toBeDefined();
  let out: InteractResult | undefined;
  h.scene.interactions.trigger(def!, { def: def!, sceneId: h.scene.sceneKey }, (r) => { out = r; });
  expect(out, `交互点 ${id} 的 handler 未产出结果（多半缺对话/策略数据）`).toBeDefined();
  return out!;
}

/** 迷你宿主：记录模态与副作用，进度与任务引擎交给 dispatch 自己写。 */
function makeEnv(progress: ProgressData, sceneId: string) {
  const quests = new QuestEngine(progress);
  const log: { dialogs: DialogData[]; folkGames: string[]; checkins: string[]; advances: QuestAdvance[]; failed: number } = {
    dialogs: [], folkGames: [], checkins: [], advances: [], failed: 0,
  };
  const env: InteractEnvironment & { finish: (matched?: boolean) => void; finishGame: (won: boolean) => void } = {
    progress,
    quests,
    activeSceneId: () => sceneId,
    openDialog: (data, onDone) => {
      log.dialogs.push(data);
      env.finish = (matched) => onDone(matched);
    },
    openFolkGame: (game, onDone) => {
      log.folkGames.push(game);
      env.finishGame = (won) => onDone(won);
    },
    toggleRaft: () => {},
    onCheckin: (id) => { log.checkins.push(id); },
    onFolkGameFailed: () => { log.failed++; },
    onAdvanced: (_stepType, advance) => { log.advances.push(advance); },
    finish: () => {},
    finishGame: () => {},
  };
  return { env, log, quests };
}

describe('交互 → 任务端到端（生产路径）', () => {
  it('龙胜梯田：阿姐对话 / 舞台对答 / 观景台打卡都有真实数据与结果', () => {
    const h = buildScene(() => new LongjiScene());
    expect(h.defs.map((d) => d.id).sort()).toEqual(['checkin-terrace', 'npc-terraces', 'stage']);
    expect(DIALOGS['npc-terraces'], 'npc-terraces 缺台词').toBeDefined();
    expect(DIALOGS['stage_longji'], 'stage_longji 缺舞台对答').toBeDefined();
    const npc = trigger(h, 'npc-terraces');
    expect(npc.kind).toBe('dialog');
    const stage = trigger(h, 'stage');
    expect(stage.kind).toBe('dialog');
    const checkin = trigger(h, 'checkin-terrace');
    expect(checkin.kind).toBe('checkin');
  });

  it('longji-tour 四步全链路完成（含 dispatch 的打卡上报）', () => {
    const progress = defaultProgress();
    const { env, log } = makeEnv(progress, 'longji');

    // 第 1 步：龙胜梯田 · 梯田阿姐
    dispatchInteractResult(trigger(buildScene(() => new LongjiScene()), 'npc-terraces'), env);
    expect(log.dialogs).toHaveLength(1);
    env.finish(true);
    expect(progress.visited).toContain('npc-terraces');
    expect(env.quests.currentStepOf('longji-tour')).toBe(1);

    // 第 2 步：歌圩集市 · 绣球架
    const marketEnv = makeEnv(progress, 'market');
    dispatchInteractResult(trigger(buildScene(() => new MarketScene()), 'game-toss'), marketEnv.env);
    marketEnv.env.finishGame(true);
    expect(progress.folkGames).toContain('game-toss');
    expect(marketEnv.env.quests.currentStepOf('longji-tour')).toBe(2);

    // 第 3 步：怀远古镇 · 彩调小舞台
    const huaiyuanEnv = makeEnv(progress, 'huaiyuan');
    dispatchInteractResult(trigger(buildScene(() => new HuaiyuanScene()), 'stage'), huaiyuanEnv.env);
    huaiyuanEnv.env.finish(true);
    expect(huaiyuanEnv.env.quests.currentStepOf('longji-tour')).toBe(3);

    // 第 4 步：四牌楼 · 街心打卡（旧实现漏了 checkin 上报 → 卡死在第 4 步）
    const sipailouEnv = makeEnv(progress, 'sipailou');
    dispatchInteractResult(trigger(buildScene(() => new SipailouScene()), 'pavilion'), sipailouEnv.env);
    expect(progress.checkins).toContain('pavilion');
    expect(sipailouEnv.log.checkins).toContain('pavilion');
    expect(sipailouEnv.env.quests.isCompleted('longji-tour')).toBe(true);

    // 收官只在最后一环报一次
    const completedAdvance = sipailouEnv.log.advances.find((a) => a.completed.length > 0);
    expect(completedAdvance?.completed.map((q) => q.id)).toContain('longji-tour');
    expect(completedAdvance!.completed.every((q) => QUESTS[q.id] === q)).toBe(true);
  });

  it('选项选错不推进任务；小游戏失败不写 folkGames', () => {
    const progress = defaultProgress();
    const { env } = makeEnv(progress, 'longji');
    dispatchInteractResult(trigger(buildScene(() => new LongjiScene()), 'stage'), env);
    env.finish(false);
    expect(progress.visited).toEqual([]);
    expect(env.quests.currentStepOf('longji-tour')).toBe(0);

    const marketEnv = makeEnv(progress, 'market');
    dispatchInteractResult(trigger(buildScene(() => new MarketScene()), 'game-toss'), marketEnv.env);
    marketEnv.env.finishGame(false);
    expect(progress.folkGames).toEqual([]);
    expect(marketEnv.log.failed).toBe(1);
  });

  it('每条任务线的每个步骤都有生产路径可达的交互点与数据', () => {
    const scenes: Record<string, Harness> = {
      sipailou: buildScene(() => new SipailouScene()),
      huaiyuan: buildScene(() => new HuaiyuanScene()),
      xiajian: buildScene(() => new XiajianScene()),
      market: buildScene(() => new MarketScene()),
      longji: buildScene(() => new LongjiScene()),
    };
    const missing: string[] = [];
    for (const quest of Object.values(QUESTS)) {
      for (const [i, step] of quest.steps.entries()) {
        const where = step.scene ?? quest.id;
        const h = scenes[where];
        if (!h) { missing.push(`${quest.id}#${i} 场景 ${where} 不存在`); continue; }
        if (step.type === 'talk') {
          const def = h.defs.find((d) => d.id === step.target);
          if (!def) missing.push(`${quest.id}#${i} talk ${step.target} 场景内无此交互点`);
          else if (!DIALOGS[step.target]) missing.push(`${quest.id}#${i} talk ${step.target} 缺 DIALOGS 台词`);
        } else if (step.type === 'collect') {
          const def = h.defs.find((d) => d.id === step.target);
          if (!def) missing.push(`${quest.id}#${i} collect ${step.target} 场景内无此收集点`);
          else if (def.kind !== 'collect') missing.push(`${quest.id}#${i} collect ${step.target} 的 kind 不是 collect`);
          if (!COLLECT_INFO[step.target]) missing.push(`${quest.id}#${i} collect ${step.target} 缺 COLLECT_INFO`);
        } else if (step.type === 'checkin') {
          if (!h.defs.some((d) => d.kind === 'checkin' && d.id === step.target)) {
            missing.push(`${quest.id}#${i} checkin ${step.target} 场景内无此打卡点`);
          }
        } else if (step.type === 'folkgame') {
          const def = h.defs.find((d) => d.id === step.target);
          // 场景注册时写入的字符串标识（InteractDef.data 为开放记录，此处只读该键）
          const questTarget = def?.data?.questTarget as string | undefined;
          if (!def) missing.push(`${quest.id}#${i} folkgame ${step.target} 场景内无此小游戏`);
          else if (questTarget !== step.target) {
            // 小游戏交互的 questTarget 必须与任务步骤 target 同名，否则胜利后上报不到
            missing.push(`${quest.id}#${i} folkgame ${step.target} 的 questTarget 不一致`);
          }
        } else {
          // perform / song：舞台对答按场景 id 取 stage_<sceneKey>
          const stageKind = step.type === 'song' ? 'song' : 'perform';
          const hasStage = h.defs.some((d) => d.kind === stageKind && d.id === step.target);
          if (!hasStage) {
            missing.push(`${quest.id}#${i} ${step.type} 场景 ${where} 无 ${stageKind} 交互点`);
          }
          if (!DIALOGS[`stage_${where}`]) {
            missing.push(`${quest.id}#${i} ${step.type} 场景 ${where} 缺 DIALOGS['stage_${where}']`);
          }
        }
      }
    }
    expect(missing, `任务步骤无生产路径:\n${missing.join('\n')}`).toEqual([]);
  });
});
