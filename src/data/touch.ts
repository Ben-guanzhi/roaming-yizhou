/**
 * 移动端输入参数（可调，纯数据）。
 * 手感调参只需改这一个文件；判定/合成逻辑见 player/inputs.ts。
 */
export const TOUCH_CFG = {
  /** 摇杆死区（向量模长低于此值视为未推动） */
  stickDeadzone: 0.12,
  /** 摇杆圆点跟随比例（dot 位移 = 向量 × R × 此值） */
  stickDotScale: 0.6,
  /** 视角拖拽灵敏度（dx→偏航、dy→俯仰，每像素） */
  lookYawPerPx: 0.005,
  lookPitchPerPx: 0.003,
  /** 相机俯仰限位（弧度） */
  pitchMin: 0.15,
  pitchMax: 1.25,
  /** 相机距离限位（滚轮 / 未用） */
  distMin: 4,
  distMax: 22,
  /** 滚轮缩放灵敏度 */
  wheelPerDelta: 0.01,
};

/** 摇杆向量：归一化到单位圆（超界夹紧），屏幕 y 向下已取反（上为正；零不产生 -0）。 */
export function stickVector(dx: number, dy: number): { x: number; y: number } {
  const len = Math.hypot(dx, dy);
  if (len > 1) { dx /= len; dy /= len; }
  return { x: dx, y: dy === 0 ? 0 : -dy };
}

/** 视角增量：屏幕像素 → 相机角度（yaw 减、pitch 加并限位）。 */
export function lookDelta(dxPx: number, dyPx: number, pitch: number): { yaw: number; pitch: number } {
  return {
    yaw: -dxPx * TOUCH_CFG.lookYawPerPx,
    pitch: Math.min(TOUCH_CFG.pitchMax, Math.max(TOUCH_CFG.pitchMin, pitch + dyPx * TOUCH_CFG.lookPitchPerPx)),
  };
}