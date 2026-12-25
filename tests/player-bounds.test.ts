/**
 * 世界边界软钳制：clampToWorldBounds 纯函数。
 * 场景 create 后调用 player.setWorldBounds(bounds)，移动/筏上更新会把坐标限制在
 * 地面范围内（留 PLAYER_RADIUS 边距），防止走出地面悬空。
 * 回归：bounds 取反/越界时必须 clamp，而不是放行。
 */
import { describe, it, expect } from 'vitest';
import { clampToWorldBounds, resolveCollision, PLAYER_RADIUS } from '../src/player/player';

const R = PLAYER_RADIUS;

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

describe('硬边界碰撞体（与软钳制同口径）', () => {
  const b = { minX: -30, maxX: 30, minZ: -30, maxZ: 30 };
  const wallT = 4;
  const span = b.maxX - b.minX + 2 * wallT;
  const walls = [
    { cx: 0, cz: b.minZ - wallT, hx: span / 2, hz: wallT },
    { cx: 0, cz: b.maxZ + wallT, hx: span / 2, hz: wallT },
    { cx: b.minX - wallT, cz: 0, hx: wallT, hz: span / 2 },
    { cx: b.maxX + wallT, cz: 0, hx: wallT, hz: span / 2 },
  ];

  it('四面墙均阻挡向外移动，且不阻挡向内移动', () => {
    for (const [start, out, back] of [
      [{ x: 0, z: b.minZ + R + 0.1 }, { x: 0, z: b.minZ - 5 }, { x: 0, z: b.minZ + 3 }],
      [{ x: 0, z: b.maxZ - R - 0.1 }, { x: 0, z: b.maxZ + 5 }, { x: 0, z: b.maxZ - 3 }],
      [{ x: b.minX + R + 0.1, z: 0 }, { x: b.minX - 5, z: 0 }, { x: b.minX + 3, z: 0 }],
      [{ x: b.maxX - R - 0.1, z: 0 }, { x: b.maxX + 5, z: 0 }, { x: b.maxX - 3, z: 0 }],
    ] as const) {
      // 按正常帧步长（≤0.5）推进，避免 DT 过大直接跨越 2 单位厚墙（隧道效应）
      let cur = { ...start };
      let hit = false;
      const dx = Math.sign(out.x - start.x);
      const dz = Math.sign(out.z - start.z);
      const steps = Math.ceil(Math.max(Math.abs(out.x - start.x), Math.abs(out.z - start.z)) / 0.5);
      for (let i = 1; i <= steps; i++) {
        const r = resolveCollision(cur.x, cur.z, start.x + dx * i * 0.5, start.z + dz * i * 0.5, walls);
        cur = { x: r.x, z: r.z };
        hit = hit || r.hit;
      }
      expect(hit, `向外移动应被阻挡：${JSON.stringify(out)}`).toBe(true);
      expect(cur.x, 'X 轴被挡时应保持原位').toBe(start.x);
      expect(cur.z, 'Z 轴被挡时应保持原位').toBe(start.z);
      const inward = resolveCollision(start.x, start.z, back.x, back.z, walls);
      expect(inward.hit, `向内移动不应被阻挡：${JSON.stringify(back)}`).toBe(false);
      expect(inward).toEqual({ x: back.x, z: back.z, hit: false });
    }
  });

  it('玩家半径与软钳制一致：硬墙停止位置与 clampToWorldBounds 边界相差 ≤ 一个帧步长', () => {
    const start = { x: 0, z: b.maxZ - R - 0.1 };
    let cur = start;
    for (let i = 1; i <= 10; i++) {
      cur = resolveCollision(cur.x, cur.z, 0, start.z + i * 0.5, walls);
      if (cur.hit) break;
    }
    const clampLimit = clampToWorldBounds(0, b.maxZ + 5, b).z;
    expect(cur.z).toBeLessThanOrEqual(clampLimit + 0.5);
    expect(cur.z).toBeGreaterThanOrEqual(clampLimit - 0.5);
  });
});