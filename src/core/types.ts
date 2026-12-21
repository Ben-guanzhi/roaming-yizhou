/**
 * 跨场景共享类型。
 */

/** 碰撞体：与渲染分离，只做阻挡。 */
export interface BoxCollider {
  /** AABB 中心（x/z）与半尺寸（x/z），y 高度不参与阻挡 */
  cx: number; cz: number; hx: number; hz: number;
}

/** 圆形碰撞体（用于牌楼门洞外侧石墙等轴对齐不便的形状的近似仍用 Box，或小障碍）。 */
export interface CircleCollider {
  cx: number; cz: number; r: number;
}

export type Collider = BoxCollider | CircleCollider;

/** 交互点定义（数据驱动，避免逐点复制逻辑）。 */
export interface InteractDef {
  id: string;
  label: string;
  /** 场景内位置（与渲染模型对齐） */
  x: number;
  z: number;
  radius: number;
  /** 交互策略 id（见 interactions/registry.ts） */
  kind: InteractKind;
  /** 策略数据（台词、物品、任务步骤等） */
  data?: Record<string, unknown>;
  /** 首次触发后才可再次交互（如对话只播一次） */
  once?: boolean;
}

export type InteractKind =
  | 'npc'
  | 'collect'
  | 'checkin'
  | 'stage'
  | 'perform'
  | 'song'
  | 'raft'
  /** 民俗小游戏（数据驱动，策略见 interactions/folkgame.ts） */
  | 'folkgame';

/** 角色外观参数（三个场景共用）。 */
export interface PlayerLook {
  shirt: number;
  pants: number;
  hair: number;
  skin: number;
  bag: number;
  /** 帽子（斗笠/布帽）颜色 */
  hat?: number;
  /** 头巾（包住头顶与后脑）颜色 */
  headscarf?: number;
  /** 腰带颜色（缺省用上衣暗色） */
  sash?: number;
  /** 披肩/坎肩颜色 */
  vest?: number;
}