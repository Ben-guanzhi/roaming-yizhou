/**
 * 共用低模人形几何体（NPC 与玩家共享同一套比例与细节）。
 * 返回带顶点色的合并盒体几何：腿/躯干/头/发/双臂/鞋，一次 Draw Call。
 * costume 选项叠加服装细节（帽/头巾/腰带/围裙/披肩），零额外 Draw Call。
 */
import * as THREE from 'three';
import { buildMergedBoxGeometry, type BoxPart } from './assets';

export interface HumanoidCostume {
  /** 帽子（斗笠/布帽）颜色 */
  hat?: number;
  /** 头巾（包住头顶与后脑）颜色 */
  headscarf?: number;
  /** 腰带颜色 */
  sash?: number;
  /** 围裙颜色 */
  apron?: number;
  /** 披肩/坎肩（肩部一层）颜色 */
  vest?: number;
  /** 发型（默认厚发块；bun=发髻；crop=短发；long=长发后披） */
  hairStyle?: 'default' | 'bun' | 'crop' | 'long';
  /** 体型：slim=瘦 / normal / stout=壮 / tall=高 */
  frame?: 'slim' | 'normal' | 'stout' | 'tall';
  /** 手持道具（并入合并几何，零额外 Draw Call） */
  prop?: 'basket' | 'pipe' | 'gourd' | 'pole';
}

export function buildHumanoidGeo(
  shirt: number,
  pants: number,
  hair: number,
  skin: number,
  costume: HumanoidCostume = {},
): THREE.BufferGeometry {
  const hairStyle = costume.hairStyle ?? 'default';
  const parts: BoxPart[] = [
    // 腿
    { x: 0, y: 0.28, z: 0, sx: 0.34, sy: 0.55, sz: 0.3, color: pants },
    // 鞋
    { x: -0.1, y: 0.04, z: 0.06, sx: 0.18, sy: 0.08, sz: 0.3, color: 0x3a2a20 },
    { x: 0.1, y: 0.04, z: 0.06, sx: 0.18, sy: 0.08, sz: 0.3, color: 0x3a2a20 },
    // 躯干
    { x: 0, y: 0.85, z: 0, sx: 0.52, sy: 0.6, sz: 0.36, color: shirt },
    // 立领（小层次）
    { x: 0, y: 1.13, z: 0, sx: 0.34, sy: 0.1, sz: 0.3, color: shade(shirt, 0.82) },
    // 腰带
    ...(costume.sash !== undefined
      ? [{ x: 0, y: 0.62, z: 0, sx: 0.56, sy: 0.1, sz: 0.4, color: costume.sash } as BoxPart]
      : []),
    // 围裙（前身）
    ...(costume.apron !== undefined
      ? [{ x: 0, y: 0.68, z: 0.19, sx: 0.42, sy: 0.52, sz: 0.06, color: costume.apron } as BoxPart]
      : []),
    // 披肩/坎肩（肩部一层，比躯干略大）
    ...(costume.vest !== undefined
      ? [{ x: 0, y: 1.06, z: 0, sx: 0.6, sy: 0.34, sz: 0.44, color: costume.vest } as BoxPart]
      : []),
    // 双臂（略外张，玩具感）
    { x: -0.36, y: 0.82, z: 0, sx: 0.14, sy: 0.56, sz: 0.16, color: shirt },
    { x: 0.36, y: 0.82, z: 0, sx: 0.14, sy: 0.56, sz: 0.16, color: shirt },
    // 手
    { x: -0.38, y: 0.52, z: 0, sx: 0.15, sy: 0.12, sz: 0.17, color: skin },
    { x: 0.38, y: 0.52, z: 0, sx: 0.15, sy: 0.12, sz: 0.17, color: skin },
    // 头
    { x: 0, y: 1.42, z: 0, sx: 0.46, sy: 0.42, sz: 0.44, color: skin },
    // 发（按发型变体）
    ...(hairStyle === 'crop'
      ? [{ x: 0, y: 1.55, z: 0, sx: 0.5, sy: 0.1, sz: 0.5, color: hair } as BoxPart]
      : hairStyle === 'long'
        ? [
            { x: 0, y: 1.56, z: 0, sx: 0.5, sy: 0.14, sz: 0.5, color: hair } as BoxPart,
            { x: 0, y: 1.38, z: -0.26, sx: 0.42, sy: 0.46, sz: 0.12, color: hair } as BoxPart,
          ]
        : hairStyle === 'bun'
          ? [
              { x: 0, y: 1.58, z: 0, sx: 0.5, sy: 0.14, sz: 0.5, color: hair } as BoxPart,
              { x: 0, y: 1.72, z: -0.12, sx: 0.24, sy: 0.24, sz: 0.24, color: hair } as BoxPart,
            ]
          : [{ x: 0, y: 1.58, z: 0, sx: 0.5, sy: 0.14, sz: 0.5, color: hair } as BoxPart]),
    // 头巾（包住头顶与后脑，压住头发）
    ...(costume.headscarf !== undefined
      ? [
          { x: 0, y: 1.6, z: -0.04, sx: 0.54, sy: 0.26, sz: 0.52, color: costume.headscarf } as BoxPart,
          { x: 0, y: 1.44, z: -0.24, sx: 0.4, sy: 0.24, sz: 0.1, color: costume.headscarf } as BoxPart,
        ]
      : []),
    // 帽子（锥形帽冠，坐在发顶）
    ...(costume.hat !== undefined
      ? [{ x: 0, y: 1.72, z: 0, sx: 0.52, sy: 0.24, sz: 0.5, color: costume.hat } as BoxPart]
      : []),
    // 眼（两个深色小点，正面 +Z）
    { x: -0.11, y: 1.44, z: 0.23, sx: 0.07, sy: 0.09, sz: 0.02, color: 0x221a12 },
    { x: 0.11, y: 1.44, z: 0.23, sx: 0.07, sy: 0.09, sz: 0.02, color: 0x221a12 },
    // 腮红（低饱和暖色，玩具感）
    { x: -0.2, y: 1.37, z: 0.21, sx: 0.08, sy: 0.06, sz: 0.02, color: 0xe8a090 },
    { x: 0.2, y: 1.37, z: 0.21, sx: 0.08, sy: 0.06, sz: 0.02, color: 0xe8a090 },
    // 手持道具（右手位置，随 NPC 一起呼吸摆动；全部并入人形几何，Draw Call 不变）
    ...(costume.prop === 'basket'
      ? ([
          // 竹篓：篓身 + 编织横纹两道 + 口沿 + 提梁弧（4 段）+ 篓内豆腐圆子
          { x: 0.42, y: 0.34, z: 0.04, sx: 0.26, sy: 0.22, sz: 0.26, color: 0x9a7448 },
          { x: 0.42, y: 0.27, z: 0.04, sx: 0.27, sy: 0.05, sz: 0.27, color: 0x7a5428 },
          { x: 0.42, y: 0.34, z: 0.04, sx: 0.27, sy: 0.05, sz: 0.27, color: 0x7a5428 },
          { x: 0.42, y: 0.41, z: 0.04, sx: 0.27, sy: 0.05, sz: 0.27, color: 0x7a5428 },
          { x: 0.42, y: 0.47, z: 0.04, sx: 0.3, sy: 0.06, sz: 0.3, color: 0x8a6438 },
          { x: 0.42, y: 0.56, z: 0.04, sx: 0.12, sy: 0.14, sz: 0.12, color: 0x7a5428 },
          { x: 0.33, y: 0.6, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0xf4ecdc },
          { x: 0.42, y: 0.62, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0xf4ecdc },
          { x: 0.51, y: 0.6, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0xf4ecdc },
          // 提梁：以篓口为心的四段弧线
          { x: 0.42, y: 0.56, z: 0.04, sx: 0.05, sy: 0.12, sz: 0.05, color: 0x6a4a28 },
          { x: 0.3, y: 0.62, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0x6a4a28 },
          { x: 0.54, y: 0.62, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0x6a4a28 },
          { x: 0.24, y: 0.66, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0x6a4a28 },
          { x: 0.6, y: 0.66, z: 0.04, sx: 0.05, sy: 0.05, sz: 0.05, color: 0x6a4a28 },
        ] as BoxPart[])
      : costume.prop === 'pipe'
        ? ([
            // 烟杆：杆身两段微弯 + 烟锅 + 咬嘴 + 烟锅余烟两缕
            { x: 0.46, y: 0.62, z: 0.12, sx: 0.05, sy: 0.34, sz: 0.05, color: 0x6a4a28 },
            { x: 0.44, y: 0.4, z: 0.12, sx: 0.05, sy: 0.2, sz: 0.05, color: 0x7a5a34 },
            { x: 0.42, y: 0.32, z: 0.12, sx: 0.12, sy: 0.1, sz: 0.12, color: 0x3a2a1a },
            { x: 0.46, y: 0.82, z: 0.12, sx: 0.05, sy: 0.06, sz: 0.05, color: 0xb8a898 },
            { x: 0.47, y: 0.92, z: 0.12, sx: 0.04, sy: 0.08, sz: 0.04, color: 0xd8d0c4 },
            { x: 0.49, y: 1.04, z: 0.12, sx: 0.03, sy: 0.06, sz: 0.03, color: 0xd8d0c4 },
          ] as BoxPart[])
        : costume.prop === 'gourd'
          ? ([
              // 水葫芦：上球 + 下球 + 颈口 + 细藤缠腰 + 高光斑
              { x: 0.44, y: 0.68, z: 0.05, sx: 0.1, sy: 0.12, sz: 0.1, color: 0xc98a3a },
              { x: 0.44, y: 0.52, z: 0.05, sx: 0.14, sy: 0.16, sz: 0.14, color: 0xb87a2a },
              { x: 0.44, y: 0.42, z: 0.05, sx: 0.13, sy: 0.14, sz: 0.13, color: 0xa86a22 },
              { x: 0.44, y: 0.62, z: 0.05, sx: 0.11, sy: 0.03, sz: 0.11, color: 0x8a5a1a },
              { x: 0.4, y: 0.76, z: 0.05, sx: 0.03, sy: 0.05, sz: 0.03, color: 0xe8b868 },
            ] as BoxPart[])
          : costume.prop === 'pole'
            ? ([
                // 挑担：横担过肩 + 两端各挂一担小箩（含口沿与货头）
                { x: 0, y: 1.16, z: 0.28, sx: 1.9, sy: 0.06, sz: 0.06, color: 0x8a6438 },
                { x: -0.82, y: 0.6, z: 0.24, sx: 0.24, sy: 0.24, sz: 0.24, color: 0x9a7448 },
                { x: -0.82, y: 0.74, z: 0.24, sx: 0.26, sy: 0.05, sz: 0.26, color: 0x8a6438 },
                { x: -0.82, y: 0.44, z: 0.24, sx: 0.05, sy: 0.16, sz: 0.05, color: 0x7a5428 },
                { x: -0.9, y: 0.66, z: 0.24, sx: 0.05, sy: 0.05, sz: 0.05, color: 0xd8a83a },
                { x: 0.82, y: 0.6, z: 0.32, sx: 0.24, sy: 0.24, sz: 0.24, color: 0x9a7448 },
                { x: 0.82, y: 0.74, z: 0.32, sx: 0.26, sy: 0.05, sz: 0.26, color: 0x8a6438 },
                { x: 0.82, y: 0.44, z: 0.32, sx: 0.05, sy: 0.16, sz: 0.05, color: 0x7a5428 },
                { x: 0.74, y: 0.66, z: 0.32, sx: 0.05, sy: 0.05, sz: 0.05, color: 0xc94a3a },
                { x: 0.9, y: 0.66, z: 0.32, sx: 0.05, sy: 0.05, sz: 0.05, color: 0x3a6a9a },
                // 绳：担与箩之间两段细绳
                { x: -0.82, y: 0.9, z: 0.24, sx: 0.02, sy: 0.28, sz: 0.02, color: 0x6a4a28 },
                { x: 0.82, y: 0.9, z: 0.32, sx: 0.02, sy: 0.28, sz: 0.02, color: 0x6a4a28 },
              ] as BoxPart[])
            : []),
  ];
  const geo = buildMergedBoxGeometry(parts);
  // 体型：整体各向异性缩放（脚底为原点，不改变站位）
  const f = costume.frame ?? 'normal';
  if (f === 'stout') geo.scale(1.08, 1.0, 1.08);
  else if (f === 'slim') geo.scale(0.92, 1.0, 0.92);
  else if (f === 'tall') geo.scale(1.0, 1.06, 1.0);
  return geo;
}

/** 颜色加深（简单十六进制运算，用于层次色）。 */
export function shade(color: number, k: number): number {
  const r = Math.round(((color >> 16) & 0xff) * k);
  const g = Math.round(((color >> 8) & 0xff) * k);
  const b = Math.round((color & 0xff) * k);
  return (r << 16) | (g << 8) | b;
}

/** 人形专用材质（vertexColors 全局唯一，颜色来自几何体顶点色）。 */
let humanoidMaterialInstance: THREE.MeshLambertMaterial | null = null;

export function humanoidMaterial(): THREE.MeshLambertMaterial {
  if (!humanoidMaterialInstance) {
    humanoidMaterialInstance = new THREE.MeshLambertMaterial({ vertexColors: true, flatShading: true });
  }
  return humanoidMaterialInstance;
}