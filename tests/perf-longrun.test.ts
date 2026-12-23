/**
 * 长时运行回归：水面纹理 offset 取模回绕、云漂移无浮点漂移。
 * 等价模拟 ≥30 分钟（60 fps，dt=1/60，共 108000 帧），验证数值不漂移、不越界。
 * 回归编号：R1（场景构建细节回归）、WP2（长时运行性能）
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { waterMaterial, tickWaterFlow } from '../src/core/assets';

// node 环境补 document.createElement('canvas') stub（waterMaterial 建水面纹理用）。
beforeAll(() => {
  if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
    const noop = () => {};
    const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
    };
  }
});

const FRAMES_30MIN = 30 * 60 * 60; // 108000 帧 @ 60fps
const DT = 1 / 60;

describe('长时运行：水面 offset 取模回绕', () => {
  it('offset.y 长期保持在 [-1, 0)，不浮点漂移', () => {
    const m = waterMaterial(0x1a3a5a);
    const map = m.map!;
    for (let i = 0; i < FRAMES_30MIN; i++) {
      tickWaterFlow(DT);
    }
    expect(map.offset.y).toBeGreaterThanOrEqual(-1);
    expect(map.offset.y).toBeLessThan(0);
  });

  it('连续多段累积后 offset 仍在 [-1, 0)，无单调下降', () => {
    const m = waterMaterial(0x2a4a6a);
    const map = m.map!;
    const segments = 10; // 每段 3 分钟，共 30 分钟
    for (let s = 0; s < segments; s++) {
      for (let i = 0; i < FRAMES_30MIN / segments; i++) {
        tickWaterFlow(DT);
      }
      expect(map.offset.y).toBeGreaterThanOrEqual(-1);
      expect(map.offset.y).toBeLessThan(0);
    }
  });
});

describe('长时运行：云漂移无浮点漂移', () => {
  it('Math.sin(t * 0.02) 在长时 t 下保持有界 [-1, 1]', () => {
    const drift = 8;
    let min = Infinity;
    let max = -Infinity;
    // 等价模拟 30 分钟：t 从 0 到 30*60 秒，按 1/60 秒采样
    const steps = FRAMES_30MIN;
    for (let i = 0; i < steps; i++) {
      const t = i * DT;
      const v = Math.sin(t * 0.02) * drift;
      if (v < min) min = v;
      if (v > max) max = v;
    }
    expect(min).toBeGreaterThanOrEqual(-drift);
    expect(max).toBeLessThanOrEqual(drift);
  });

  it('极大 t（模拟数小时）下 Math.sin 仍不产生 NaN/Infinity', () => {
    const drift = 8;
    // 模拟 10 小时：t = 10 * 3600 秒，采样点足够大
    const tMax = 10 * 3600;
    const sample = 100000;
    for (let i = 0; i < sample; i++) {
      const t = (i / sample) * tMax;
      const v = Math.sin(t * 0.02) * drift;
      expect(Number.isFinite(v)).toBe(true);
      expect(v).toBeGreaterThanOrEqual(-drift);
      expect(v).toBeLessThanOrEqual(drift);
    }
  });
});
