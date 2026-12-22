/**
 * 交互注册表：场景构建时注册 InteractDef，每帧由场景控制器查询
 * 最近的交互点并驱动 UI 提示；E 键 / 按钮触发对应策略。
 *
 * 策略层（P2-2）：kind → handler 表是唯一分发点（main.ts 不再持有
 * 交互 switch）。场景在 create 期通过 `bindStrategy` 注入策略集；
 * handler 不直接写进度/弹对话，而是产出 `InteractResult` 交回 main
 * 执行（模态、进度、存档仍归 main）。未绑定的 kind 触发时静默忽略。
 * `InteractDef.once` 在此消费：已触发过的 once 点位不再命中 `nearest`。
 */
import type { InteractDef, InteractKind } from '../core/types';
import type { DialogData } from '../data/npc';

export interface InteractContext {
  def: InteractDef;
  /** 交互发生时的场景 id（跨场景任务线校验用） */
  sceneId: string;
}

/** 策略产出：main 据此执行进度写入 / 对话 / 小游戏 / 任务推进。 */
export type InteractResult =
  /** NPC 对话 / 收集物说明 / 舞台对答：打开对话，结束后按 step 上报任务 */
  | { kind: 'dialog'; data: DialogData; step: { type: string; target: string } }
  /** 打卡：写入 checkins 并提示 */
  | { kind: 'checkin'; id: string }
  /** 民俗小游戏：打开对应小游戏，胜利后按 target 上报任务 */
  | { kind: 'folkgame'; game: 'toss' | 'rhythm' | 'memory'; target: string }
  /** 竹筏：由场景处理（登筏 / 离筏），main 不介入 */
  | { kind: 'raft' };

export type InteractHandler = (ctx: InteractContext) => InteractResult | void;

/** 策略集：场景在 create 期注入（main 按结果执行模态/进度/存档）。 */
export type InteractStrategySet = Partial<Record<InteractKind, InteractHandler>>;

export class InteractionRegistry {
  private defs: InteractDef[] = [];
  private handlers = new Map<InteractKind, InteractHandler>();
  /** once 点位已触发集合（clear 时重置） */
  private fired = new Set<string>();

  register(def: InteractDef): void {
    this.defs.push(def);
  }

  /** 注入策略集（覆盖同名 kind）。 */
  bindStrategy(set: InteractStrategySet): void {
    for (const kind of Object.keys(set) as InteractKind[]) {
      const h = set[kind];
      if (h) this.handlers.set(kind, h);
    }
  }

  /** 注册单个策略实现（每个策略 kind 只有一个实现）。 */
  registerHandler(kind: InteractKind, h: InteractHandler): void {
    this.handlers.set(kind, h);
  }

  defsOf(): readonly InteractDef[] {
    return this.defs;
  }

  clear(): void {
    this.defs.length = 0;
    this.fired.clear();
  }

  /**
   * 找到距离玩家最近且在其声明半径内的交互点。
   * 生效半径以 def.radius 为准（场景数据所有）；参数 cap 仅作为安全上限
   * （如 UI 提示距离），不得小于 def.radius 否则声明半径失效。
   * once 点位触发过后不再命中。
   */
  nearest(x: number, z: number, cap = Infinity): InteractDef | null {
    let best: InteractDef | null = null;
    let bestD = Infinity;
    for (const d of this.defs) {
      if (d.once && this.fired.has(d.id)) continue;
      const dist = Math.hypot(d.x - x, d.z - z);
      if (dist <= d.radius && dist < bestD && dist <= cap) {
        best = d;
        bestD = dist;
      }
    }
    return best;
  }

  /**
   * 触发交互点：once 点位记入已触发集合，随后分发到对应策略。
   * handler 返回 InteractResult 时透传给 onResult（main 执行模态/进度）。
   */
  trigger(def: InteractDef, ctx: InteractContext, onResult?: (r: InteractResult) => void): void {
    if (def.once) this.fired.add(def.id);
    const h = this.handlers.get(def.kind);
    if (!h) return;
    const result = h(ctx);
    if (result && onResult) onResult(result);
  }
}