/**
 * 任务引擎：数据驱动的步骤状态机。
 * 步骤类型：talk | collect | checkin | perform | song
 * 每个步骤绑定进度标记（visited / collected / checkins / performed / quests）。
 */
import type { ProgressData } from '../core/persistence';

export type QuestStepType = 'talk' | 'collect' | 'checkin' | 'perform' | 'song' | 'folkgame';

export interface QuestStep {
  type: QuestStepType;
  /** 目标 id（NPC id、物品 id、地点 id 等） */
  target: string;
  /** 完成后的提示文案（数据由场景提供，可由文化顾问替换） */
  hint: string;
  /** 跨场景任务线用：此步所在场景 id；缺省 = 任意场景可做 */
  scene?: string;
}

export interface QuestDef {
  id: string;
  title: string;
  steps: QuestStep[];
  /** 全部完成后的奖励文案 */
  reward: string;
  /** 跨场景任务线：覆盖的场景列表；缺省 = 单场景任务 */
  scenes?: string[];
}

export class QuestEngine {
  constructor(private progress: ProgressData) {}

  /**
   * 替换底层进度对象（云合并/清空/注销后 main 会生成新对象）。
   * 必须同步，否则引擎继续读写已游离的旧对象，任务推进不落盘。
   */
  setProgress(progress: ProgressData): void {
    this.progress = progress;
  }

  /**
   * 选项对话选错时不得推进任何任务（清单：选错顺序不完成任务）。
   * 把守卫做成纯函数便于单测：matched=false 时调用方应直接跳过全部 report。
   */
  static shouldAdvance(matched: boolean): boolean {
    return matched;
  }

  currentStepOf(questId: string): number {
    return this.progress.questSteps[questId] ?? 0;
  }

  isCompleted(questId: string): boolean {
    return this.progress.quests[questId] === true;
  }

  /** 标记某类进度（talk→visited, collect→collected, checkin→checkins, perform→performed, song→visited）。 */
  static markFor(step: QuestStep, p: ProgressData): void {
    switch (step.type) {
      case 'talk':
      case 'song':
        if (!p.visited.includes(step.target)) p.visited.push(step.target);
        break;
      case 'collect':
        if (!p.collected.includes(step.target)) p.collected.push(step.target);
        break;
      case 'checkin':
        if (!p.checkins.includes(step.target)) p.checkins.push(step.target);
        break;
      case 'perform':
        if (!p.performed.includes(step.target)) p.performed.push(step.target);
        break;
      case 'folkgame':
        if (!p.folkGames.includes(step.target)) p.folkGames.push(step.target);
        break;
    }
  }

  /**
   * 上报一次进度事件（如完成一次 NPC 对话）。
   * 返回该事件推进到的步骤序号（不倒退）；全步骤完成时标记 quest 完成。
   * sceneId：事件发生的场景；步骤声明了 scene 的跨场景任务线只接受匹配的场景事件。
   */
  report(questId: string, quest: QuestDef, stepType: QuestStepType, target: string, sceneId?: string): number {
    const idx = this.progress.questSteps[questId] ?? 0;
    if (this.progress.quests[questId] === true) return quest.steps.length;
    let step = idx;
    // 连续消费已满足的步骤（支持跳级收集）
    while (step < quest.steps.length) {
      const s = quest.steps[step];
      if (s.scene && s.scene !== sceneId) break;
      if (s.type === stepType && s.target === target) {
        QuestEngine.markFor(s, this.progress);
        step++;
        continue;
      }
      break;
    }
    if (step > idx) this.progress.questSteps[questId] = step;
    if (step >= quest.steps.length) {
      this.progress.quests[questId] = true;
      this.progress.questSteps[questId] = step;
    }
    return step;
  }

  /** 当前应展示的步骤（供 HUD/任务面板）。 */
  current(questId: string, quest: QuestDef): QuestStep | null {
    if (this.progress.quests[questId] === true) return null;
    const idx = this.progress.questSteps[questId] ?? 0;
    return quest.steps[idx] ?? null;
  }
}