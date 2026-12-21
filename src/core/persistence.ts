/**
 * 场景进度持久化（localStorage）。结构化数据，坏数据自动重置。
 */

export interface ProgressData {
  soundOn: boolean;
  quality: 'low' | 'high';
  /** 已打卡地点 id 列表 */
  checkins: string[];
  /** 已收集物品 id 列表 */
  collected: string[];
  /** 已完成的交互 id 列表（NPC 对话过、触发过表演等） */
  visited: string[];
  /** 已完成的关卡 id 列表（彩调舞台表演次数按关卡记） */
  performed: string[];
  /** 已完成的民俗小游戏 id 列表（歌圩集市等场景） */
  folkGames: string[];
  /** 任务 id → 完成状态 */
  quests: Record<string, boolean>;
  /** 任务 id → 当前步骤序号 */
  questSteps: Record<string, number>;
}

const STORAGE_KEY = 'roaming-yizhou/progress/v1';

export function defaultProgress(): ProgressData {
  return {
    soundOn: true,
    quality: 'high',
    checkins: [],
    collected: [],
    visited: [],
    performed: [],
    folkGames: [],
    quests: {},
    questSteps: {},
  };
}

export function loadProgress(): ProgressData {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultProgress();
    const parsed = JSON.parse(raw) as Partial<ProgressData>;
    const base = defaultProgress();
    return {
      soundOn: parsed.soundOn ?? base.soundOn,
      quality: parsed.quality === 'low' ? 'low' : base.quality,
      checkins: Array.isArray(parsed.checkins) ? parsed.checkins : [],
      collected: Array.isArray(parsed.collected) ? parsed.collected : [],
      visited: Array.isArray(parsed.visited) ? parsed.visited : [],
      performed: Array.isArray(parsed.performed) ? parsed.performed : [],
      folkGames: Array.isArray(parsed.folkGames) ? parsed.folkGames : [],
      quests: parsed.quests && typeof parsed.quests === 'object' ? parsed.quests : {},
      questSteps: parsed.questSteps && typeof parsed.questSteps === 'object' ? parsed.questSteps : {},
    };
  } catch {
    return defaultProgress();
  }
}

export function saveProgress(p: ProgressData): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(p));
  } catch {
    /* 隐私模式等场景下静默失败，不影响游戏 */
  }
}

export function clearProgress(): void {
  try {
    localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* ignore */
  }
}

/** 数组包含判定（小工具，供 quests / collect 判定复用）。 */
export function hasAll(arr: string[], ids: string[]): boolean {
  return ids.every((id) => arr.includes(id));
}