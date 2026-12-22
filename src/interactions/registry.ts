/**
 * 交互注册表：场景构建时注册 InteractDef，每帧由场景控制器查询
 * 最近的交互点并驱动 UI 提示；E 键 / 按钮触发对应策略。
 * 策略 id → handler 表（数据驱动，避免逐点复制逻辑）。
 */
import type { InteractDef, InteractKind } from '../core/types';
import type { QuestEngine } from './quests';

export interface InteractContext {
  def: InteractDef;
  quests: QuestEngine;
  /** 提交已完成步骤（NPC 对话、表演、打卡等通用完成入口） */
  completeStep: (step: string) => void;
}

export type InteractHandler = (ctx: InteractContext) => void;

export class InteractionRegistry {
  private defs: InteractDef[] = [];
  private handlers = new Map<InteractKind, InteractHandler>();

  register(def: InteractDef): void {
    this.defs.push(def);
  }

  /** 注册策略实现（每个策略 id 只有一个实现）。 */
  registerHandler(kind: InteractKind, h: InteractHandler): void {
    this.handlers.set(kind, h);
  }

  defsOf(): readonly InteractDef[] {
    return this.defs;
  }

  clear(): void {
    this.defs.length = 0;
  }

  /**
   * 找到距离玩家最近且在其声明半径内的交互点。
   * 生效半径以 def.radius 为准（场景数据所有）；参数 cap 仅作为安全上限
   * （如 UI 提示距离），不得小于 def.radius 否则声明半径失效。
   */
  nearest(x: number, z: number, cap = Infinity): InteractDef | null {
    let best: InteractDef | null = null;
    let bestD = Infinity;
    for (const d of this.defs) {
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist <= d.radius && dist < bestD && dist <= cap) {
        best = d;
        bestD = dist;
      }
    }
    return best;
  }

  trigger(def: InteractDef, ctx: InteractContext): void {
    const h = this.handlers.get(def.kind);
    if (h) h(ctx);
  }
}