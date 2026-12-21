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

  it('斜向撞墙：可沿墙滑动（X 通过）', () => {
    const wall: BoxCollider = { cx: 0, cz: 5, hx: 2, hz: 0.5 };
    const r = resolveCollision(0, 0, 3, 4.9, [wall]);
    expect(r.x).toBeCloseTo(3);      // X 轴通过
    expect(r.z).toBeCloseTo(0);      // Z 轴被挡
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

  it('圆形碰撞体同样阻挡', () => {
    const c = { cx: 0, cz: 0, r: 1 };
    const r = resolveCollision(2, 0, 0, 0, [c]);
    expect(r.x).toBeCloseTo(2);
    expect(r.hit).toBe(true);
  });
});