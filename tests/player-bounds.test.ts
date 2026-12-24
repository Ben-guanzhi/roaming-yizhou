/**
 * 世界边界软钳制：clampToWorldBounds 纯函数。
 * 场景 create 后调用 player.setWorldBounds(bounds)，移动/筏上更新会把坐标限制在
 * 地面范围内（留 PLAYER_RADIUS 边距），防止走出地面悬空。
 * 回归：bounds 取反/越界时必须 clamp，而不是放行。
 */
import { describe, it, expect } from 'vitest';
import { clampToWorldBounds } from '../src/player/player';

const R = 0.45;

describe('clampToWorldBounds', () => {
  it('边界内原样返回（含负坐标）', () => {
    expect(clampToWorldBounds(0, 0, { minX: -100, maxX: 100, minZ: -100, maxZ: 100 })).toEqual({ x: 0, z: 0 });
    expect(clampToWorldBounds(-40, 77, { minX: -100, maxX: 100, minZ: -100, maxZ: 100 })).toEqual({ x: -40, z: 77 });
  });

  it('X 越界只钳 X，Z 保持原值', () => {
    const b = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    expect(clampToWorldBounds(1000, 12.5, b)).toEqual({ x: 100 - R, z: 12.5 });
    expect(clampToWorldBounds(-1000, -12.5, b)).toEqual({ x: -100 + R, z: -12.5 });
  });

  it('Z 越界只钳 Z，X 保持原值', () => {
    const b = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    expect(clampToWorldBounds(7.25, 1000, b)).toEqual({ x: 7.25, z: 100 - R });
    expect(clampToWorldBounds(7.25, -1000, b)).toEqual({ x: 7.25, z: -100 + R });
  });

  it('两轴同时越界时分别钳制', () => {
    const b = { minX: -55, maxX: 55, minZ: -105, maxZ: 105 };
    expect(clampToWorldBounds(1e9, -1e9, b)).toEqual({ x: 55 - R, z: -105 + R });
  });

  it('非对称边界按各轴独立处理', () => {
    const b = { minX: -50, maxX: 10, minZ: -20, maxZ: 30 };
    expect(clampToWorldBounds(0, 0, b)).toEqual({ x: 0, z: 0 });
    expect(clampToWorldBounds(1000, 1000, b)).toEqual({ x: 10 - R, z: 30 - R });
    expect(clampToWorldBounds(-1000, -1000, b)).toEqual({ x: -50 + R, z: -20 + R });
  });

  it('恰好在边界内侧（留半径）时不被误钳', () => {
    const b = { minX: -100, maxX: 100, minZ: -100, maxZ: 100 };
    expect(clampToWorldBounds(100 - R - 1e-9, -100 + R + 1e-9, b)).toEqual({
      x: 100 - R - 1e-9,
      z: -100 + R + 1e-9,
    });
  });
});