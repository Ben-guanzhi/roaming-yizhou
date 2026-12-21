/**
 * 民俗小游戏：公共判定（数据驱动策略，纯函数可单测）。
 * 三款小游戏共用本模块：判定逻辑一处实现，交互点只提供数据与成败回调。
 * 小游戏文案（名字/描述）在 src/data/npc.ts，集中可替换、待文化顾问审核。
 */

export interface TossConfig {
  /** 需要接住的球数 */
  targetHits: number;
  /** 接球判定半宽（世界单位） */
  windowX: number;
}

export interface RhythmConfig {
  /** 需要敲对的拍子序列（键名，如 A/S/D/F） */
  sequence: string[];
  /** 单拍容差（毫秒，理想间隔 ±window） */
  windowMs: number;
  /** 理想拍间隔（毫秒） */
  beatMs: number;
}

/** 抛绣球单次尝试：投球位置与接球框位置。 */
export interface TossAttempt {
  dropX: number;
  basketX: number;
}

/** 抛绣球判定：球落点与接球框距离在窗口内即接住。 */
export function judgeTossHit(attempt: TossAttempt, cfg: TossConfig): boolean {
  return Math.abs(attempt.dropX - attempt.basketX) <= cfg.windowX;
}

/**
 * 抛绣球整局：依次投球，统计接住数。
 * @param attempts 每次投球（dropX）序列
 * @returns hits 接住数；done 达到目标；failed 球用尽未达标
 */
export function runTossGame(
  attempts: number[],
  basketXs: number[],
  cfg: TossConfig,
): { hits: number; done: boolean; failed: boolean } {
  let hits = 0;
  for (let i = 0; i < attempts.length; i++) {
    if (judgeTossHit({ dropX: attempts[i], basketX: basketXs[i] }, cfg)) hits++;
    if (hits >= cfg.targetHits) return { hits, done: true, failed: false };
  }
  return { hits, done: false, failed: hits < cfg.targetHits };
}

/** 打扁担单次输入：键名与相对首拍的时间（毫秒）。 */
export interface RhythmInput {
  key: string;
  t: number;
}

/** 织锦（图案记忆）配置：各轮纹样长度。 */
export interface MemoryConfig {
  /** 各轮纹样长度（逐轮递增） */
  rounds: number[];
  /** 色线数（色块/按钮序号 0..colors-1） */
  colors: number;
}

/** 生成一轮纹样（纯函数，rng 可注入便于测试）。 */
export function generatePattern(len: number, colors: number, rng: () => number = Math.random): number[] {
  const out: number[] = [];
  for (let i = 0; i < len; i++) out.push(Math.floor(rng() * colors) % colors);
  return out;
}

/**
 * 织锦判定：玩家复述的色序与纹样逐位比对。
 * @returns correct 已按对的位数；done 当前轮复述完成；failed 输入与纹样不符
 */
export function judgeMemory(inputs: number[], pattern: number[]): { correct: number; done: boolean; failed: boolean } {
  let correct = 0;
  for (let i = 0; i < inputs.length && i < pattern.length; i++) {
    if (inputs[i] === pattern[i]) correct++;
    else return { correct, done: false, failed: true };
  }
  return { correct, done: inputs.length >= pattern.length, failed: false };
}

/**
 * 打扁担判定：键序与拍点双重校验（键错或超窗均记一拍失败）。
 * @returns correct 连续正确的拍数（从头计）；done 全对；failed 中断
 */
export function judgeRhythm(
  inputs: RhythmInput[],
  cfg: RhythmConfig,
): { correct: number; done: boolean; failed: boolean } {
  const beat = cfg.beatMs;
  let prevT = inputs.length > 0 ? inputs[0].t : 0;
  let correct = 0;
  for (let i = 0; i < inputs.length && i < cfg.sequence.length; i++) {
    const expect = cfg.sequence[i];
    const okKey = inputs[i].key === expect;
    // 首拍不查间隔，其后查与上一拍间隔是否落在容差内
    const okTiming = i === 0 || Math.abs(inputs[i].t - prevT - beat) <= cfg.windowMs;
    if (okKey && okTiming) {
      correct++;
    } else {
      return { correct, done: false, failed: true };
    }
    prevT = inputs[i].t;
  }
  return { correct, done: correct >= cfg.sequence.length, failed: false };
}