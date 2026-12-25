/**
 * 竹筏航线：折线取点单调性、起终点正确、yaw 在段内连续；
 * 离筏上岸安全、竹林撒点确定性与避让。
 */
import { describe, it, expect } from 'vitest';
import { pathPoint, RIVER_PATH, SPAWN, riverColliders, raftExitPoint, bambooScatter } from '../src/scenes/xiajian';
import { resolveCollision, PLAYER_RADIUS } from '../src/player/player';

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
  const R = PLAYER_RADIUS;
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

describe('离筏上岸安全（回归：固定外推 5.0 在急弯可能落进相邻水盒 → 锁死）', () => {
  const R = PLAYER_RADIUS;
  const inRiver = (x: number, z: number) =>
    riverColliders().some((c) => Math.abs(x - c.cx) < c.hx + R && Math.abs(z - c.cz) < c.hz + R);

  it('整条航线沿途法线外推均能找到安全上岸点（非 null）', () => {
    // 沿航线密集采样（含急弯），每个点的外推必须落在任何碰撞体之外
    let total = 0;
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      total += Math.hypot(RIVER_PATH[i + 1][0] - RIVER_PATH[i][0], RIVER_PATH[i + 1][1] - RIVER_PATH[i][1]);
    }
    for (let t = 0; t <= total; t += 1.5) {
      const p = pathPoint(t);
      const exit = raftExitPoint(p);
      expect(exit, `t=${t.toFixed(1)} 无安全上岸点`).not.toBeNull();
      expect(inRiver(exit!.x, exit!.z)).toBe(false);
    }
  });

  it('旧逻辑固定外推 5.0 确实存在落入水盒的航段（守住这个坑）', () => {
    // 旧代码：teleport(p.x + cos(yaw+π/2)*5, p.z + sin(yaw+π/2)*5)
    let bad = 0;
    let total = 0;
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      total += Math.hypot(RIVER_PATH[i + 1][0] - RIVER_PATH[i][0], RIVER_PATH[i + 1][1] - RIVER_PATH[i][1]);
    }
    for (let t = 0; t <= total; t += 1.5) {
      const p = pathPoint(t);
      const nx = Math.cos(p.yaw + Math.PI / 2);
      const nz = Math.sin(p.yaw + Math.PI / 2);
      if (inRiver(p.x + nx * 5.0, p.z + nz * 5.0)) bad++;
    }
    // 存在急弯使旧逻辑落进水盒（否则说明坑已消失，测试失去意义）
    expect(bad).toBeGreaterThan(0);
  });
});

describe('竹林撒点（固定种子 + 避让）', () => {
  it('同种子两次撒点结果完全一致（确定性）', () => {
    const a = bambooScatter(20, 30, 12, 101);
    const b = bambooScatter(20, 30, 12, 101);
    expect(a).toEqual(b);
  });

  it('撒点不落入河道碰撞盒与结构碰撞盒', () => {
    const R = PLAYER_RADIUS;
    const inBox = (x: number, z: number, c: { cx: number; cz: number; hx: number; hz: number }) =>
      Math.abs(x - c.cx) < c.hx + R && Math.abs(z - c.cz) < c.hz + R;
    const STRUCT = [
      { cx: -12.5, cz: 14.5, hx: 4.5, hz: 2.5 },
      { cx: 13, cz: 2, hx: 2.5, hz: 2.5 },
    ];
    // 与场景实际竹丛一致（含河道附近竹丛，验证避让有效）
    for (const [gx, gz, n, seed] of [[-16, -30, 40, 101], [14, -12, 36, 138], [-18, 8, 44, 175], [16, 26, 40, 212]] as const) {
      const pts = bambooScatter(gx, gz, n, seed);
      expect(pts.length).toBe(n);
      for (const p of pts) {
        for (const c of riverColliders()) expect(inBox(p.x, p.z, c)).toBe(false);
        for (const c of STRUCT) expect(inBox(p.x, p.z, c)).toBe(false);
      }
    }
  });
});