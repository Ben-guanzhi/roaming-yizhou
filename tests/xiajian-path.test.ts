/**
 * 竹筏航线：折线取点单调性、起终点正确、yaw 在段内连续。
 */
import { describe, it, expect } from 'vitest';
import { pathPoint, RIVER_PATH, SPAWN, riverColliders } from '../src/scenes/xiajian';
import { resolveCollision } from '../src/player/player';

describe('pathPoint（下枧河竹筏航线）', () => {
  it('起点与终点对应折线首尾', () => {
    const start = pathPoint(0);
    expect(start.x).toBeCloseTo(RIVER_PATH[0][0]);
    expect(start.z).toBeCloseTo(RIVER_PATH[0][1]);
    // 用足够大的 t（超过总长）取到终点
    let total = 0;
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      total += Math.hypot(
        RIVER_PATH[i + 1][0] - RIVER_PATH[i][0],
        RIVER_PATH[i + 1][1] - RIVER_PATH[i][1],
      );
    }
    const end = pathPoint(total);
    const last = RIVER_PATH[RIVER_PATH.length - 1];
    expect(end.x).toBeCloseTo(last[0], 5);
    expect(end.z).toBeCloseTo(last[1], 5);
  });

  it('沿折线 t 增大时位置连续（无跳变）', () => {
    let prev = pathPoint(0);
    const step = 0.5;
    let total = 0;
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      total += Math.hypot(
        RIVER_PATH[i + 1][0] - RIVER_PATH[i][0],
        RIVER_PATH[i + 1][1] - RIVER_PATH[i][1],
      );
    }
    for (let t = step; t <= total; t += step) {
      const p = pathPoint(t);
      const d = Math.hypot(p.x - prev.x, p.z - prev.z);
      expect(d).toBeLessThanOrEqual(step * 1.5 + 1e-6);
      prev = p;
    }
  });

  it('yaw 始终为有限数（筏体可旋转）', () => {
    for (let t = 0; t <= 40; t += 3.7) {
      const p = pathPoint(t);
      expect(Number.isFinite(p.yaw)).toBe(true);
      expect(Number.isFinite(p.x)).toBe(true);
      expect(Number.isFinite(p.z)).toBe(true);
    }
  });
});

describe('下枧河出生点安全（回归：出生在碰撞盒内会被锁死）', () => {
  const R = 0.45; // PLAYER_RADIUS
  const inside = (x: number, z: number) =>
    riverColliders().some((c) => Math.abs(x - c.cx) < c.hx + R && Math.abs(z - c.cz) < c.hz + R);

  it('SPAWN 不落在任何水域碰撞体内', () => {
    expect(inside(SPAWN[0], SPAWN[1])).toBe(false);
  });

  it('从 SPAWN 可移动（四个方向都至少能走一步）', () => {
    const cs = riverColliders();
    for (const [dx, dz] of [[1, 0], [-1, 0], [0, 1], [0, -1]] as const) {
      const r = resolveCollision(SPAWN[0], SPAWN[1], SPAWN[0] + dx * 0.3, SPAWN[1] + dz * 0.3, cs);
      expect(r.hit).toBe(false);
    }
  });

  it('旧出生点 (3,-42) 确实在碰撞体内（守住这个坑）', () => {
    expect(inside(3, -42)).toBe(true);
  });
});