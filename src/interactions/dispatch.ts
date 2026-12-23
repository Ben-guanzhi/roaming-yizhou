/**
 * 交互结果执行（生产与单测共用的唯一入口）。
 *
 * 背景：策略层（strategies.ts）只产出 `InteractResult`；把它落到进度与任务上的
 * 逻辑此前写在 main.ts 的 switch 里，单测无法触达——结果「打卡不推进任务」这类
 * 缺陷只能靠人工发现。现在流程在此固定：
 *
 *   策略 → InteractResult → dispatchInteractResult → 进度写入 + QuestEngine.report
 *
 * 宿主（main）只提供模态与副作用（存档 / 音效 / 提示），不再自行决定是否上报任务。
 */
import type { InteractResult } from './registry';
import type { DialogData } from '../data/npc';
import { QuestEngine } from './quests';
import type { QuestDef, QuestStepType } from './quests';
import type { ProgressData } from '../core/persistence';
import { QUESTS } from '../data/quests';

/** 一次事件对任务线的推进结果。 */
export interface QuestAdvance {
  /** 至少推进了一条任务线的步骤 */
  advanced: boolean;
  /** 本次事件收官的任务线 */
  completed: QuestDef[];
}

/** 把一次事件上报给全部任务线，返回推进与收官结果。 */
export function advanceQuests(
  quests: QuestEngine,
  stepType: QuestStepType,
  target: string,
  sceneId: string,
): QuestAdvance {
  const wasCompleted = new Map<string, boolean>();
  let advanced = false;
  for (const quest of Object.values(QUESTS)) {
    wasCompleted.set(quest.id, quests.isCompleted(quest.id));
    const before = quests.currentStepOf(quest.id);
    const after = quests.report(quest.id, quest, stepType, target, sceneId);
    if (after > before) advanced = true;
  }
  const completed = Object.values(QUESTS)
    .filter((q) => quests.isCompleted(q.id) && !wasCompleted.get(q.id));
  return { advanced, completed };
}

/** 宿主能力：模态展示 + 副作用。进度与任务引擎由 dispatch 自己写。 */
export interface InteractEnvironment {
  readonly progress: ProgressData;
  readonly quests: QuestEngine;
  /** 回调触发时的当前场景 id（对话期间可能切场景） */
  activeSceneId(): string;
  openDialog(data: DialogData, onDone: (matched?: boolean) => void): void;
  openFolkGame(game: 'toss' | 'rhythm' | 'memory', onDone: (won: boolean) => void): void;
  toggleRaft(): void;
  /** 打卡提示：先于任务推进提示调用（后者可覆盖） */
  onCheckin(id: string): void;
  /** 小游戏失败：不写进度，仅提示重试 */
  onFolkGameFailed(): void;
  /** 事件已写入进度：宿主负责存档、HUD 刷新、音效与收官提示 */
  onAdvanced(stepType: QuestStepType, advance: QuestAdvance): void;
}

/**
 * 执行策略产物。
 * - 对话：选项选错（matched === false）不记进度；Esc 关闭不回调，同样不记。
 * - 打卡：写 checkins 并上报 `checkin` 步骤（此前漏掉上报，导致打卡类任务线卡死）。
 * - 小游戏：胜利才记 folkGames 并上报。
 * - 竹筏：交给场景。
 */
export function dispatchInteractResult(result: InteractResult, env: InteractEnvironment): void {
  switch (result.kind) {
    case 'dialog': {
      const { data, step } = result;
      env.openDialog(data, (matched) => {
        // 选项选错不记进度；Esc 关闭不回调，同样不记（守卫在引擎侧，单测同源）
        if (!QuestEngine.shouldAdvance(matched !== false)) return;
        const { progress } = env;
        if (step.type === 'talk' && !progress.visited.includes(step.target)) {
          progress.visited.push(step.target);
        }
        if (step.type === 'collect' && !progress.collected.includes(step.target)) {
          progress.collected.push(step.target);
        }
        const stepType = step.type as QuestStepType;
        env.onAdvanced(stepType, advanceQuests(env.quests, stepType, step.target, env.activeSceneId()));
      });
      break;
    }
    case 'checkin': {
      const { progress } = env;
      if (!progress.checkins.includes(result.id)) progress.checkins.push(result.id);
      env.onCheckin(result.id);
      env.onAdvanced('checkin', advanceQuests(env.quests, 'checkin', result.id, env.activeSceneId()));
      break;
    }
    case 'folkgame': {
      const { game, target } = result;
      env.openFolkGame(game, (won) => {
        if (!won) {
          env.onFolkGameFailed();
          return;
        }
        const { progress } = env;
        if (!progress.folkGames.includes(target)) progress.folkGames.push(target);
        env.onAdvanced('folkgame', advanceQuests(env.quests, 'folkgame', target, env.activeSceneId()));
      });
      break;
    }
    case 'raft':
      env.toggleRaft();
      break;
  }
}
