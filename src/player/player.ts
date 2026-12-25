/**
 * 玩家角色：低模模型 + 圆柱碰撞体 + 轴分离碰撞解算 + 贴地假阴影。
 * 移动策略由外部注入（桌面 WASD / 移动端摇杆）。
 */
import * as THREE from 'three';
import { boxMesh, cylMesh, sphereMesh } from '../core/assets';
import { shade } from '../core/humanoid';
import type { BoxCollider, CircleCollider, PlayerLook } from '../core/types';

export const PLAYER_RADIUS = 0.45;
const WALK_SPEED = 4.2;

/** 世界边界（软钳制）：防止玩家走出地面悬空。纯函数，可单测。 */
export interface WorldBounds {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
}

/** 软钳制：把坐标 clamp 到边界内，留 PLAYER_RADIUS 边距。 */
export function clampToWorldBounds(x: number, z: number, b: WorldBounds): { x: number; z: number } {
  const r = PLAYER_RADIUS;
  return {
    x: Math.max(b.minX + r, Math.min(b.maxX - r, x)),
    z: Math.max(b.minZ + r, Math.min(b.maxZ - r, z)),
  };
}

/** 碰撞解算：先 X 后 Z 轴分离推回，返回是否发生碰撞。纯函数，可单测。 */
export function resolveCollision(
  x: number,
  z: number,
  nx: number,
  nz: number,
  colliders: Array<BoxCollider | CircleCollider>,
): { x: number; z: number; hit: boolean } {
  let hit = false;
  let px = nx;
  let pz = nz;
  // 逐轴解算：X 轴用旧 z，Z 轴必须用已解算的 px（若用旧 x，斜向切入盒子角时
  // 两轴各自在盒外通过、组合落入扩展 AABB，下一帧起两轴全被挡 → 永久锁死）
  for (const step of [
    { axis: 0 as const, fixed: z, moving: nx }, // X 轴
    { axis: 1 as const, fixed: x, moving: nz }, // Z 轴
  ]) {
    const tryX = step.axis === 0 ? step.moving : px;
    const tryZ = step.axis === 1 ? step.moving : z;
    let collide = false;
    for (const c of colliders) {
      if (isCircle(c)) {
        const dx = tryX - c.cx;
        const dz = tryZ - c.cz;
        const rr = c.r + PLAYER_RADIUS;
        collide = dx * dx + dz * dz < rr * rr;
      } else {
        collide = Math.abs(tryX - c.cx) < c.hx + PLAYER_RADIUS
          && Math.abs(tryZ - c.cz) < c.hz + PLAYER_RADIUS;
      }
      if (collide) break;
    }
    // 仅本轴尝试移动：若碰撞则保持本轴原位
    if (step.axis === 0) px = collide ? x : step.moving;
    else pz = collide ? z : step.moving;
    if (collide) hit = true;
  }
  return { x: px, z: pz, hit };
}

function isCircle(c: BoxCollider | CircleCollider): c is CircleCollider {
  return (c as CircleCollider).r !== undefined;
}

export interface MoveInput {
  /** 相对于相机朝向的移动向量（已归一化或零向量） */
  moveX: number;
  moveZ: number;
}

export class Player {
  readonly root = new THREE.Group();
  private colliders: Array<BoxCollider | CircleCollider> = [];
  private pos = new THREE.Vector3(0, 0, 6);
  private worldBounds: WorldBounds | null = null;
  private look: PlayerLook;
  private armL: THREE.Group | null = null;
  private armR: THREE.Group | null = null;
  private moving = false;
  /** 累积动画时间：主循环在模态/暂停期不调用 update，dt 不累加，恢复后相位连续。 */
  private animT = 0;

  constructor(look: PlayerLook) {
    this.look = look;
    this.buildModel();
    this.root.position.copy(this.pos);
  }

  get position(): THREE.Vector3 {
    return this.pos;
  }

  addCollider(c: BoxCollider | CircleCollider): void {
    this.colliders.push(c);
  }

  clearColliders(): void {
    this.colliders.length = 0;
  }

  /** 设置世界边界（场景 create 时调用）。 */
  setWorldBounds(b: WorldBounds): void {
    this.worldBounds = b;
  }

  /** 注册与 WorldBounds 等价的四面硬碰撞体，并同步软钳制边界。
   * 让出生点校验、可达性测试与运行时消费同一套边界约束；软钳制仍保留兜底。 */
  setWorldBoundaryColliders(b: WorldBounds): void {
    this.clearColliders();
    this.clearWorldBounds();
    const thickness = 2;
    const spanX = b.maxX - b.minX;
    const spanZ = b.maxZ - b.minZ;
    const cx = (b.minX + b.maxX) / 2;
    const cz = (b.minZ + b.maxZ) / 2;
    // 墙从边界外推：内边位于边界 - PLAYER_RADIUS 处（与 resolveCollision 的扩展
    // AABB 对齐），越过边界的帧先撞墙；墙宽取「边界跨度 + 2*thickness」覆盖四角，
    // 避免角缝漏出。帧步长受 WALK_SPEED*dt 限制，无法一次跨过 2*thickness 厚墙。
    const wallT = thickness * 2;
    const wallSpanX = spanX + 2 * wallT;
    const wallSpanZ = spanZ + 2 * wallT;
    for (const c of [
      { cx, cz: b.minZ - wallT, hx: wallSpanX / 2, hz: wallT },
      { cx, cz: b.maxZ + wallT, hx: wallSpanX / 2, hz: wallT },
      { cx: b.minX - wallT, cz, hx: wallT, hz: wallSpanZ / 2 },
      { cx: b.maxX + wallT, cz, hx: wallT, hz: wallSpanZ / 2 },
    ]) {
      this.addCollider(c);
    }
    this.setWorldBounds(b);
  }

  /** 清除世界边界（切场景时由 SceneBase.init 调用 clearColliders 时同步清除）。 */
  clearWorldBounds(): void {
    this.worldBounds = null;
  }

  /** 每帧驱动：外部计算 move 向量后调用。 */
  update(move: MoveInput, camYaw: number, dt: number): void {
    this.animT += dt;
    if (move.moveX !== 0 || move.moveZ !== 0) {
      this.moving = true;
      // 相机朝向旋转移动向量
      const cos = Math.cos(camYaw), sin = Math.sin(camYaw);
      const wx = move.moveX * cos - move.moveZ * sin;
      const wz = move.moveX * sin + move.moveZ * cos;
      const len = Math.hypot(wx, wz) || 1;
      const nx = this.pos.x + (wx / len) * WALK_SPEED * dt;
      const nz = this.pos.z + (wz / len) * WALK_SPEED * dt;
      const r = resolveCollision(this.pos.x, this.pos.z, nx, nz, this.colliders);
      this.pos.x = r.x;
      this.pos.z = r.z;
      // 世界边界软钳制（R5 设计债：防止走出地面悬空）
      if (this.worldBounds) {
        const c = clampToWorldBounds(this.pos.x, this.pos.z, this.worldBounds);
        this.pos.x = c.x;
        this.pos.z = c.z;
      }
      // 面向移动方向
      const targetYaw = Math.atan2(wx, wz);
      this.root.rotation.y = lerpAngle(this.root.rotation.y, targetYaw, 0.18);
    } else {
      this.moving = false;
    }
    // 行走摆臂 / 静止呼吸
    const t = this.animT;
    const swing = this.moving ? Math.sin(t * 9) * 0.55 : Math.sin(t * 1.6) * 0.06;
    if (this.armL) this.armL.rotation.x = swing;
    if (this.armR) this.armR.rotation.x = -swing;
    this.root.position.set(this.pos.x, Math.sin(this.animT / 480) * 0.05, this.pos.z);
    try {
      const w = window as unknown as { __playerPos?: { x: number; z: number } };
      w.__playerPos = { x: this.pos.x, z: this.pos.z };
    } catch {}
  }

  // ---- 竹筏载具 ----
  private raftOffset = 0;    // 筏上横向偏移（左右）
  private onRaft = false;

  get isOnRaft(): boolean {
    return this.onRaft;
  }

  /** 登上竹筏：记录当前状态，玩家后续跟随筏移动。 */
  boardRaft(): void {
    this.onRaft = true;
  }

  /** 离筏：回到普通行走。 */
  leaveRaft(): void {
    this.onRaft = false;
    this.raftOffset = 0;
  }

  /**
   * 竹筏帧更新：由场景驱动（沿河道折线前进）。
   * @param arrived 场景判定的靠岸状态（raftT >= 航线总长）；返回值原样透出，
   *                供调用方（main 循环）做「到达后停止横向输入」等决策。
   */
  updateOnRaft(
    raftX: number, raftZ: number, raftYaw: number,
    lateral: number, dt: number, arrived: boolean,
  ): boolean {
    if (!this.onRaft) return false;
    this.animT += dt;
    // 靠岸后横向输入冻结（玩家停驻筏上，不再漂移到筏边）
    if (!arrived) {
      this.raftOffset += lateral * 2.4 * dt;
      this.raftOffset = Math.max(-2.2, Math.min(2.2, this.raftOffset));
    }
    const cos = Math.cos(raftYaw);
    const sin = Math.sin(raftYaw);
    this.pos.x = raftX + cos * this.raftOffset;
    this.pos.z = raftZ + sin * this.raftOffset;
    if (this.worldBounds) {
      const c = clampToWorldBounds(this.pos.x, this.pos.z, this.worldBounds);
      this.pos.x = c.x;
      this.pos.z = c.z;
    }
    this.root.rotation.y = raftYaw;
    // 站在筏面上，随浪轻晃
    this.root.position.set(
      this.pos.x,
      0.42 + Math.sin(this.animT / 360) * 0.08,
      this.pos.z,
    );
    return arrived;
  }

  /** 瞬移（登岸 / 场景初始化）。 */
  teleport(x: number, z: number): void {
    this.pos.set(x, 0, z);
    this.root.position.copy(this.pos);
  }

  private buildModel(): void {
    const g = new THREE.Group();
    // 腿（裤色）
    g.add(cylMesh(0.16, 0.55, this.look.pants, 0.0));
    // 鞋
    for (const side of [-0.1, 0.1]) {
      const shoe = boxMesh(0.18, 0.09, 0.3, 0x3a2a20);
      shoe.position.set(side, 0.05, 0.06);
      g.add(shoe);
    }
    // 上衣
    const shirt = boxMesh(0.52, 0.6, 0.34, this.look.shirt);
    shirt.position.y = 0.85;
    g.add(shirt);
    // 坎肩/披肩（肩部一层，比躯干略大）
    if (this.look.vest !== undefined) {
      const vest = boxMesh(0.6, 0.34, 0.44, this.look.vest);
      vest.position.y = 1.06;
      g.add(vest);
    }
    // 腰带（缺省用上衣暗色）
    const sash = boxMesh(0.56, 0.1, 0.4, this.look.sash ?? shade(this.look.shirt, 0.6));
    sash.position.y = 0.62;
    g.add(sash);
    // 立领
    const collar = boxMesh(0.34, 0.1, 0.3, shade(this.look.shirt, 0.82));
    collar.position.y = 1.13;
    g.add(collar);
    // 双臂（枢轴在肩：外层 group 定位 + 内层圆柱偏移，随行走摆动）
    const armProto = cylMesh(0.075, 0.52, this.look.shirt, 0);
    const armGeo = armProto.geometry;
    const armMat = armProto.material;
    const pivotL = new THREE.Group();
    pivotL.position.set(-0.34, 1.1, 0);
    const armLm = new THREE.Mesh(armGeo, armMat);
    armLm.scale.set(0.15, 0.52, 0.15);
    armLm.position.y = -0.26;
    pivotL.add(armLm);
    const pivotR = new THREE.Group();
    pivotR.position.set(0.34, 1.1, 0);
    const armRm = new THREE.Mesh(armGeo, armMat);
    armRm.scale.set(0.15, 0.52, 0.15);
    armRm.position.y = -0.26;
    pivotR.add(armRm);
    g.add(pivotL, pivotR);
    this.armL = pivotL;
    this.armR = pivotR;
    // 头
    const head = sphereMesh(0.24, this.look.skin);
    head.position.y = 1.42;
    g.add(head);
    // 头发
    const hair = boxMesh(0.5, 0.14, 0.5, this.look.hair);
    hair.position.y = 1.56;
    g.add(hair);
    // 头巾（包住头顶与后脑）
    if (this.look.headscarf !== undefined) {
      const scarfTop = boxMesh(0.54, 0.26, 0.52, this.look.headscarf);
      scarfTop.position.set(0, 1.6, -0.04);
      g.add(scarfTop);
      const scarfBack = boxMesh(0.4, 0.24, 0.1, this.look.headscarf);
      scarfBack.position.set(0, 1.44, -0.24);
      g.add(scarfBack);
    }
    // 帽子（坐在发顶）
    if (this.look.hat !== undefined) {
      const hat = boxMesh(0.52, 0.24, 0.5, this.look.hat);
      hat.position.y = 1.72;
      g.add(hat);
    }
    // 眼
    for (const side of [-0.11, 0.11]) {
      const eye = boxMesh(0.06, 0.08, 0.02, 0x221a12);
      eye.position.set(side, 1.44, 0.21);
      g.add(eye);
    }
    // 背包
    const bag = boxMesh(0.34, 0.4, 0.18, this.look.bag);
    bag.position.set(0, 0.95, -0.28);
    g.add(bag);
    this.root.add(g);
  }
}

function lerpAngle(a: number, b: number, t: number): number {
  let d = b - a;
  while (d > Math.PI) d -= Math.PI * 2;
  while (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}