/**
 * 交互策略工厂（P2-2）：数据驱动的 kind → handler 映射。
 *
 * 场景在 create 期以本工厂注入策略（`interactions.bindStrategy`），
 * 交互分发不再依赖 main.ts 的 switch。handler 只产出 InteractResult
 * （对话数据 / 打卡 id / 小游戏参数 / 竹筏），模态、进度与存档仍由
 * main 执行——场景不持有 Game 引用，保持可单测（纯函数 + 数据表）。
 *
 * 数据表全部在 src/data（npc.ts / quests.ts），文化顾问只改字符串。
 */
import type { InteractResult, InteractStrategySet } from './registry';
import { DIALOGS, COLLECT_INFO } from '../data/npc';

export interface StageDialogs {
  /** 彩调舞台对答（perform），按场景 id 取 `stage_<id>` */
  perform: string;
  /** 对歌台对答（song），按场景 id 取 `stage_<id>` */
  song: string;
}

/**
 * 构造策略集。`stage` 参数提供本场景的舞台对答数据 id（`stage_<sceneKey>`），
 * 其余策略（npc / collect / checkin / folkgame / raft）与场景无关。
 */
export function makeInteractStrategy(stage: StageDialogs): InteractStrategySet {
  const strategy: InteractStrategySet = {
    npc: (ctx): InteractResult | void => {
      const data = DIALOGS[ctx.def.id];
      if (!data) return;
      return { kind: 'dialog', data, step: { type: 'talk', target: ctx.def.id } };
    },
    collect: (ctx): InteractResult | void => {
      const info = COLLECT_INFO[ctx.def.id];
      if (!info) return;
      return {
        kind: 'dialog',
        data: { mode: 'sequence', lines: [{ speaker: info.name, text: info.flavor }] },
        step: { type: 'collect', target: ctx.def.id },
      };
    },
    checkin: (ctx): InteractResult => ({ kind: 'checkin', id: ctx.def.id }),
    perform: (): InteractResult | void => {
      const data = DIALOGS[stage.perform];
      if (!data) return;
      return { kind: 'dialog', data, step: { type: 'perform', target: 'stage' } };
    },
    song: (): InteractResult | void => {
      const data = DIALOGS[stage.song];
      if (!data) return;
      return { kind: 'dialog', data, step: { type: 'song', target: 'stage' } };
    },
    folkgame: (ctx): InteractResult | void => {
      const data = ctx.def.data as { game?: 'toss' | 'rhythm' | 'memory'; questTarget?: string } | undefined;
      if (!data?.game || !data.questTarget) return;
      return { kind: 'folkgame', game: data.game, target: data.questTarget };
    },
    raft: (): InteractResult => ({ kind: 'raft' }),
  };
  return strategy;
}

/** 场景舞台对答数据 id（`stage_<sceneKey>`；无对歌台的场景传空串）。 */
export function stageDialogId(sceneKey: string): StageDialogs {
  const id = `stage_${sceneKey}`;
  return { perform: id, song: id };
}

