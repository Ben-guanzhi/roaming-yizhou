/**
 * 民俗小游戏配置（可调参数集中于此，供文化顾问调参与游戏策划平衡）。
 * 玩法判定仍是纯函数（interactions/folkgame.ts），本文件只提供参数。
 * 全部为游戏化创作数值，标注待文化顾问审核。
 */
import type { TossConfig, RhythmConfig, MemoryConfig } from '../interactions/folkgame';

/** 抛绣球：接 3 球，窗口半宽 0.9（世界单位）。 */
export const TOSS_CFG: TossConfig = { targetHits: 3, windowX: 0.9 };

/** 打扁担：A S D F 四拍，容差 ±260ms，节拍 620ms。 */
export const RHYTHM_CFG: RhythmConfig = {
  sequence: ['A', 'S', 'D', 'F'],
  windowMs: 260,
  beatMs: 620,
};

/** 织锦：三轮纹样长度递增（3/4/5），四色线。 */
export const MEMORY_CFG: MemoryConfig = { rounds: [3, 4, 5], colors: 4 };

/** 织锦四色线（游戏创作文案，待文化顾问审核）。 */
export const THREAD_COLORS = ['#c94a3a', '#d8a83a', '#3a6a9a', '#4a8a5a'];