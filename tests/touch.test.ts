/**
 * 移动端输入纯函数：摇杆向量归一化与视角增量。
 */
import { describe, it, expect } from 'vitest';
import { stickVector, lookDelta, TOUCH_CFG } from '../src/data/touch';

describe('stickVector', () => {
  it('屏幕坐标 → 上为正的摇杆向量（右下推 → x 正 y 负）', () => {
    const v = stickVector(0.5, 0.5);
    expect(v.x).toBeCloseTo(0.5);
    expect(v.y).toBeCloseTo(-0.5);
  });

  it('超单位圆向量归一化（长度 > 1 夹紧到 1）', () => {
    const v = stickVector(2, 0);
    expect(Math.hypot(v.x, v.y)).toBeCloseTo(1);
    const v2 = stickVector(0.6, 0.8);
    expect(Math.hypot(v2.x, v2.y)).toBeCloseTo(1);
  });

  it('原点不动', () => {
    const v = stickVector(0, 0);
    expect(v.x).toBe(0);
    expect(v.y).toBe(0);
  });
});

describe('lookDelta', () => {
  it('向右拖 → 偏航为负（yaw 减）', () => {
    const d = lookDelta(100, 0, 0.55);
    expect(d.yaw).toBeCloseTo(-100 * TOUCH_CFG.lookYawPerPx);
    expect(d.pitch).toBeCloseTo(0.55);
  });

  it('俯仰限位（不低于 pitchMin，不高于 pitchMax）', () => {
    expect(lookDelta(0, 500, 0.2).pitch).toBeCloseTo(TOUCH_CFG.pitchMax);
    expect(lookDelta(0, -500, 1.2).pitch).toBeCloseTo(TOUCH_CFG.pitchMin);
  });

  it('小增量按灵敏度缩放', () => {
    const d = lookDelta(10, 10, 0.55);
    expect(d.yaw).toBeCloseTo(-0.05);
    expect(d.pitch).toBeCloseTo(0.55 + 10 * TOUCH_CFG.lookPitchPerPx);
  });
});