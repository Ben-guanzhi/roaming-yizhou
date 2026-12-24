/**
 * 碰撞解算：轴分离推回、不穿墙、门洞可通行、边界约束。
 */
import { describe, it, expect } from 'vitest';
import { resolveCollision } from '../src/player/player';
import type { BoxCollider } from '../src/core/types';

describe('resolveCollision', () => {
  it('自由空间不发生位移修正', () => {
    const r = resolveCollision(0, 0, 1, 1, []);
    expect(r.x).toBeCloseTo(1);
    expect(r.z).toBeCloseTo(1);
    expect(r.hit).toBe(false);
  });

  it('正面撞墙：本轴被挡，另一轴仍可滑动', () => {
    // 墙在 z=5，玩家从 z=0 向 +z 直撞
    const wall: BoxCollider = { cx: 0, cz: 5, hx: 2, hz: 0.5 };
    const r = resolveCollision(0, 0, 0, 4.9, [wall]);
    expect(r.z).toBeCloseTo(0);      // Z 轴被挡
    expect(r.x).toBeCloseTo(0);
    expect(r.hit).toBe(true);
  });

  it('斜向撞墙：X 轴自由，Z 轴被墙挡（沿墙滑行）', () => {
    const wall: BoxCollider = { cx: 0, cz: 5, hx: 2, hz: 0.5 };
    // 玩家在 z=0（远离墙面），斜向目标 (1, 4.9)：X 方向尚未到墙可通过，Z 方向撞墙被挡
    const r = resolveCollision(0, 0, 1, 4.9, [wall]);
    expect(r.x).toBeCloseTo(1);      // X 轴通过
    expect(r.z).toBeCloseTo(0);      // Z 轴被挡
    expect(r.hit).toBe(true);
  });

  it('沿墙平行移动：X 轴可通过（滑行）', () => {
    const wall: BoxCollider = { cx: 0, cz: 5, hx: 2, hz: 0.5 };
    // 玩家已在墙前，沿 X 方向移动：x=3 在墙端之外可通过，Z 方向无墙阻挡
    const r = resolveCollision(0, 0, 3, 0, [wall]);
    expect(r.x).toBeCloseTo(3);      // X 轴通过（滑行）
    expect(r.z).toBeCloseTo(0);
    expect(r.hit).toBe(false);
  });

  it('牌楼门洞：中央通道无碰撞体可穿行', () => {
    // 模拟四牌楼南墙：两段墙在 z=14（±x），门洞在 x≈0
    const walls: BoxCollider[] = [
      { cx: -14, cz: 12.5, hx: 0.9, hz: 4.7 },
      { cx: 14, cz: 12.5, hx: 0.9, hz: 4.7 },
      { cx: -12.5, cz: -14, hx: 4.7, hz: 0.9 },
      { cx: 12.5, cz: -14, hx: 4.7, hz: 0.9 },
      { cx: -14, cz: 14, hx: 1.9, hz: 1.9 },
      { cx: 14, cz: 14, hx: 1.9, hz: 1.9 },
    ];
    // 从门洞外走向门洞内：应畅通
    const r = resolveCollision(0, 16, 0, 13, walls);
    expect(r.z).toBeCloseTo(13);
    expect(r.hit).toBe(false);
  });

  it('斜向切入盒角：不落入扩展 AABB（否则下一帧起两轴全被挡，永久锁死）', () => {
    // 盒中心 (0,0)、半宽 1；玩家半径 0.45 → 扩展 AABB 为 ±1.45。
    // 从角外 (1.5,1.5) 斜向进入：X 轴在旧 z=1.5 处通过，Z 轴必须用已解算的 px 判定。
    const box: BoxCollider = { cx: 0, cz: 0, hx: 1, hz: 1 };
    const r = resolveCollision(1.5, 1.5, 1.4, 1.4, [box]);
    expect(r.hit).toBe(true);
    expect(r.x).toBeCloseTo(1.4);
    expect(r.z).toBeCloseTo(1.5); // Z 被挡，停在扩展盒外
    const inside = Math.abs(r.x) < 1.45 && Math.abs(r.z) < 1.45;
    expect(inside).toBe(false);
    // 下一帧仍可沿滑动方向离开，不会两轴同时锁死
    const r2 = resolveCollision(r.x, r.z, 1.4, 1.4, [box]);
    expect(Math.abs(r2.x) < 1.45 && Math.abs(r2.z) < 1.45).toBe(false);
  });

  it('圆形碰撞体同样阻挡', () => {
    const c = { cx: 0, cz: 0, r: 1 };
    const r = resolveCollision(2, 0, 0, 0, [c]);
    expect(r.x).toBeCloseTo(2);
    expect(r.hit).toBe(true);
  });
});