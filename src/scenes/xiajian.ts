/**
 * 场景：下枧河
 * 弯曲河道（S 形折线，水域禁入）、两岸喀斯特峰林（InstancedMesh）、
 * 竹林（InstancedMesh）、竹筏载具（自动漂流 + 横向移动）、流河寨、对歌台。
 * 任务「寻找三段山歌」：周大哥 → 对歌台下第二句 → 流河寨屋檐第三句 → 对歌台对歌。
 *
 * 注：山歌/对话为游戏创作文本，非真实壮族语言；由文化顾问可替换。
 * 受宜州文化启发的游戏化创作，非精确测绘复刻。
 */
import * as THREE from 'three';
import {
  buildMergedBoxGeometry, meshFromMerged, boxMesh, cylMesh, coneMesh,
  planeMesh, GEO, sharedMaterial, waterMaterial, tickWaterFlow,
  pineTree, buildGrassTufts, buildBankStones, buildSkyDome, buildCloudGroup,
} from '../core/assets';
import { P, GROUND_COOL, FOG_COOL, SKY_TOP_COOL, SKY_MID_COOL } from '../core/palette';
import { buildHumanoidGeo, humanoidMaterial } from '../core/humanoid';
import type { SceneModule, SceneContext } from '../core/sceneManager';
import type { Player } from '../player/player';
import { InteractionRegistry } from '../interactions/registry';
import type { InteractDef, Collider } from '../core/types';

const C = {
  ground: GROUND_COOL,
  bank: 0xb8cf96,
  water: P.water,
  water2: P.waterDeep,
  peak: 0x6f9a86,
  peak2: 0x82ab94,
  bamboo: P.green,
  bambooLeaf: P.greenDark,
  wood: P.wood,
  woodDark: P.woodDark,
  roof: P.roof,
  raft: 0xb08a50,
  raftDark: 0x8a6a3e,
  shirtA: 0x4a7d8c,
  shirtB: 0xc96a4a,
};

/** 河道折线（下游 → 上游），河宽 7（导出供单元测试）。 */
export const RIVER_PATH: Array<[number, number]> = [
  [0, -46],
  [9, -33],
  [-7, -19],
  [7, -5],
  [-9, 9],
  [6, 23],
  [0, 40],
];

/** 沿折线按距离取点与朝向（导出供单元测试）。 */
export function pathPoint(t: number): { x: number; z: number; yaw: number } {
  let acc = 0;
  for (let i = 0; i < RIVER_PATH.length - 1; i++) {
    const [ax, az] = RIVER_PATH[i];
    const [bx, bz] = RIVER_PATH[i + 1];
    const seg = Math.hypot(bx - ax, bz - az);
    if (t <= acc + seg || i === RIVER_PATH.length - 2) {
      const k = seg === 0 ? 0 : (t - acc) / seg;
      const x = ax + (bx - ax) * k;
      const z = az + (bz - az) * k;
      return { x, z, yaw: Math.atan2(bx - ax, bz - az) };
    }
    acc += seg;
  }
  const last = RIVER_PATH[RIVER_PATH.length - 1];
  return { x: last[0], z: last[1], yaw: 0 };
}

function pathLength(): number {
  let acc = 0;
  for (let i = 0; i < RIVER_PATH.length - 1; i++) {
    acc += Math.hypot(
      RIVER_PATH[i + 1][0] - RIVER_PATH[i][0],
      RIVER_PATH[i + 1][1] - RIVER_PATH[i][1],
    );
  }
  return acc;
}

/** 下枧河出生点（码头岸边）。必须落在所有碰撞体之外，否则轴分离解算会把玩家锁死。 */
export const SPAWN: [number, number] = [2, -44.5];

/** 水域禁入碰撞体（轴对齐近似，导出供单元测试验证出生点安全）。 */
export function riverColliders(): Array<{ cx: number; cz: number; hx: number; hz: number }> {
  const out: Array<{ cx: number; cz: number; hx: number; hz: number }> = [];
  for (let i = 0; i < RIVER_PATH.length - 1; i++) {
    const [ax, az] = RIVER_PATH[i];
    const [bx, bz] = RIVER_PATH[i + 1];
    const len = Math.hypot(bx - ax, bz - az);
    out.push({
      cx: (ax + bx) / 2,
      cz: (az + bz) / 2,
      hx: len / 2 + 0.4,
      hz: 3.1,
    });
  }
  return out;
}

/** 玩家碰撞半径（与 player.ts 的 PLAYER_RADIUS 一致；碰撞判定同款）。 */
const PLAYER_RADIUS = 0.45;

/** 场景内固定结构碰撞盒（寨子 + 对歌台后墙）：竹林/离筏需避开。 */
const STRUCTURE_BOXES: Array<{ cx: number; cz: number; hx: number; hz: number }> = [
  { cx: -12.5, cz: 14.5, hx: 4.5, hz: 2.5 }, // 流河寨外圈
  { cx: 13, cz: -0.6, hx: 2.6, hz: 0.6 },   // 对歌台后墙
];

/**
 * 离筏上岸点：沿筏位置法线向外找第一个不落入任何碰撞体（水域/建筑）的位置。
 * 固定外推 5.0 在急弯处可能落进相邻河段水盒（轴分离解算对「起点已在盒内」永久判碰 → 锁死）。
 * 返回 null 表示 12 步内找不到安全点（调用方应保留原位并提示）。
 */
export function raftExitPoint(p: { x: number; z: number; yaw: number }): { x: number; z: number } | null {
  const nx = Math.cos(p.yaw + Math.PI / 2);
  const nz = Math.sin(p.yaw + Math.PI / 2);
  for (let d = 4; d <= 12; d += 0.5) {
    const x = p.x + nx * d;
    const z = p.z + nz * d;
    const inRiver = riverColliders().some((c) => Math.abs(x - c.cx) < c.hx + PLAYER_RADIUS && Math.abs(z - c.cz) < c.hz + PLAYER_RADIUS);
    const inStruct = STRUCTURE_BOXES.some((c) => Math.abs(x - c.cx) < c.hx + PLAYER_RADIUS && Math.abs(z - c.cz) < c.hz + PLAYER_RADIUS);
    if (!inRiver && !inStruct) return { x, z };
  }
  return null;
}

/** 竹林撒点（固定种子 LCG，确定性）：避开河道碰撞盒与寨子/对歌台结构盒。 */
export function bambooScatter(
  gx: number, gz: number, n: number, seed: number,
): Array<{ x: number; z: number; h: number }> {
  let s = seed >>> 0;
  const rand = () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const out: Array<{ x: number; z: number; h: number }> = [];
  let guard = 0;
  while (out.length < n && guard < n * 8) {
    guard++;
    const x = gx + (rand() - 0.5) * 9;
    const z = gz + (rand() - 0.5) * 9;
    const inRiver = riverColliders().some((c) => Math.abs(x - c.cx) < c.hx + PLAYER_RADIUS && Math.abs(z - c.cz) < c.hz + PLAYER_RADIUS);
    const inStruct = STRUCTURE_BOXES.some((c) => Math.abs(x - c.cx) < c.hx + PLAYER_RADIUS && Math.abs(z - c.cz) < c.hz + PLAYER_RADIUS);
    if (inRiver || inStruct) continue;
    out.push({ x, z, h: 4 + rand() * 2.5 });
  }
  return out;
}

/** 人形 NPC 共用 core/humanoid（带手臂/鞋/五官）。 */

export class XiajianScene implements SceneModule {
  readonly id = '下枧河';
  readonly scene = new THREE.Scene();
  readonly interactions = new InteractionRegistry();
  private colliders: Collider[] = [];
  private builtGeos: THREE.BufferGeometry[] = [];
  private instanced: THREE.InstancedMesh[] = [];
  private waterSegs: Array<{ mesh: THREE.Mesh; geo: THREE.BufferGeometry; phase: number }> = [];
  private npcGroups: THREE.Group[] = [];
  private cloudGroup = new THREE.Group();
  private player!: Player;
  private ctx!: SceneContext;

  private raftGroup = new THREE.Group();
  private raftT = 0;
  private raftArrived = false;
  private lateralInput = 0;
  private arrivedHintShown = false;
  private raftDef!: InteractDef;

  create(ctx: SceneContext): void {
    this.ctx = ctx;
    this.player = ctx.player;
    this.player.clearColliders();
    this.player.leaveRaft();
    this.colliders.length = 0;
    this.builtGeos.length = 0;
    this.instanced.length = 0;
    this.raftT = 0;
    this.raftArrived = false;
    this.arrivedHintShown = false;

    this.buildLighting();
    this.buildTerrain();
    this.buildRiver();
    this.buildBankTrees();
    this.buildBankStones();
    this.buildPeaks();
    this.buildBamboo();
    this.buildVillage();
    this.buildStage();
    this.buildRaft();
    this.buildNPCs();
    this.buildClouds();
    this.registerInteractions();
    // 出生点在码头岸边（不能在 (3,-42)：那落在第 0 段水域碰撞盒内，轴分离解算会把玩家锁死）
    ctx.player.teleport(SPAWN[0], SPAWN[1]);
  }

  update(dt: number): void {
    const t = performance.now() / 1000;
    // 水面纹理流动（全局推进）
    tickWaterFlow(dt);
    // 水面起伏（每段错相位）。注意：水面段 rotation.x=-π/2，局部 +Y 经映射后垂直分量为零
    // （setY 实为水平抖动），必须用局部 +Z（映射到世界 +Y）才有垂直起伏——与怀远一致。
    for (const seg of this.waterSegs) {
      const pos = seg.geo.attributes.position as THREE.BufferAttribute;
      const orig = seg.phase;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        pos.setZ(i, Math.sin(x * 1.3 + t * 1.8 + orig) * 0.05);
      }
      pos.needsUpdate = true;
    }
    // 云缓慢漂移
    this.cloudGroup.position.x = Math.sin(t * 0.02) * 6;
    // NPC 待机呼吸（错相位）
    this.npcGroups.forEach((g, i) => {
      g.position.y = Math.sin(t * 1.6 + i * 2.1) * 0.03;
    });
    // 竹筏前进
    if (this.player.isOnRaft && !this.raftArrived) {
      this.raftT += 2.6 * dt;
      if (this.raftT >= pathLength()) {
        this.raftT = pathLength();
        this.raftArrived = true;
        if (!this.arrivedHintShown) {
          this.arrivedHintShown = true;
          this.ctx.hud.showQuestDone('竹筏已靠岸——按 E 下筏，步行回程');
        }
      }
    }
    const p = pathPoint(this.raftT);
    this.raftGroup.position.set(p.x, 0.12, p.z);
    this.raftGroup.rotation.y = -p.yaw;
    if (this.player.isOnRaft) {
      this.player.updateOnRaft(p.x, p.z, -p.yaw, this.lateralInput, dt, this.raftArrived);
    }
    // 登筏点跟随竹筏
    this.raftDef.x = p.x;
    this.raftDef.z = p.z;
    this.raftDef.label = this.player.isOnRaft ? '下竹筏' : '登上竹筏';
  }

  dispose(_ctx: SceneContext): void {
    for (const g of this.builtGeos) g.dispose();
    this.builtGeos.length = 0;
    for (const seg of this.waterSegs) seg.geo.dispose();
    this.waterSegs.length = 0;
    for (const im of this.instanced) {
      this.scene.remove(im);
      im.dispose();
    }
    this.instanced.length = 0;
    this.colliders.length = 0;
    this.scene.remove(this.raftGroup);
    this.player.clearColliders();
    this.player.leaveRaft();
    this.interactions.clear();
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
  }

  /** 登筏 / 离筏（main 的 raft 交互策略调用）。 */
  boardRaft(): void {
    if (this.player.isOnRaft) return;
    const p = pathPoint(this.raftT);
    this.player.teleport(p.x, p.z - 2.5);
    this.player.boardRaft();
  }

  leaveRaft(): void {
    if (!this.player.isOnRaft) return;
    const p = pathPoint(this.raftT);
    // 上岸：沿法线外推找安全点（固定 5.0 在急弯处可能落进相邻河段水盒 → 轴分离解算锁死）
    const exit = raftExitPoint(p);
    if (exit) {
      this.player.teleport(exit.x, exit.z);
    } else {
      this.ctx.hud.showQuestDone('离岸太急，筏先靠回码头——稍后再试');
    }
    this.player.leaveRaft();
    // 筏重置回码头，供再次乘坐
    this.raftT = 0;
    this.raftArrived = false;
    this.arrivedHintShown = false;
  }

  /** main 每帧传入的横向输入。 */
  onRaftInput(lateral: number): void {
    this.lateralInput = lateral;
  }

  private buildLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xdcecf5, 0x9ab074, 0.95));
    const sun = new THREE.DirectionalLight(0xfff2d8, 0.85);
    sun.position.set(25, 45, -15);
    this.scene.add(sun);
    this.scene.fog = new THREE.Fog(FOG_COOL, 50, 160);
    // 天空穹顶（河谷更清透的天顶色）
    const sky = buildSkyDome(SKY_TOP_COOL, FOG_COOL, SKY_MID_COOL);
    this.builtGeos.push(sky.geometry);
    this.scene.add(sky);
  }

  private buildTerrain(): void {
    const ground = planeMesh(220, 220, C.ground);
    ground.position.y = -0.02;
    this.scene.add(ground);
    // 河岸沙土带（沿折线分段）
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      const [ax, az] = RIVER_PATH[i];
      const [bx, bz] = RIVER_PATH[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      for (const side of [-1, 1]) {
        const bank = planeMesh(2.6, len + 2, C.bank);
        bank.position.set(
          (ax + bx) / 2 + Math.cos(yaw + Math.PI / 2) * side * 4.8,
          -0.01,
          (az + bz) / 2 + Math.sin(yaw + Math.PI / 2) * side * 4.8,
        );
        bank.rotation.x = -Math.PI / 2;
        bank.rotation.z = -yaw;
        this.scene.add(bank);
      }
    }
  }

  /** 水面分段（独立几何体供顶点起伏动画）+ 水域禁入碰撞体。 */
  private buildRiver(): void {
    for (let i = 0; i < RIVER_PATH.length - 1; i++) {
      const [ax, az] = RIVER_PATH[i];
      const [bx, bz] = RIVER_PATH[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const yaw = Math.atan2(bx - ax, bz - az);
      const color = i % 2 ? C.water2 : C.water;
      // 每段独立几何体（顶点动画互不干扰）
      const geo = new THREE.PlaneGeometry(7, len + 1.5, 8, 2);
      const water = new THREE.Mesh(geo, waterMaterial(color));
      water.position.set((ax + bx) / 2, 0.02, (az + bz) / 2);
      water.rotation.x = -Math.PI / 2;
      water.rotation.z = -yaw;
      this.scene.add(water);
      this.waterSegs.push({ mesh: water, geo, phase: i * 1.7 });
    }
    // 水域碰撞（玩家不可下水；竹筏不受其影响）—— 与 riverColliders() 同源，测试验证出生点安全
    for (const c of riverColliders()) this.colliders.push(c);
    // 注意：碰撞体为轴对齐近似，河面分段较直，误差可接受
  }

  /** 河岸行道树（沿折线两岸）。 */
  private buildBankTrees(): void {
    for (let i = 1; i < 5; i++) {
      const t = (i / 5) * pathLength();
      const p = pathPoint(t);
      for (const side of [-1, 1]) {
        const tree = pineTree(i % 2 ? P.greenDark : P.green);
        tree.position.set(
          p.x + Math.cos(p.yaw + Math.PI / 2) * side * 8.5,
          0,
          p.z + Math.sin(p.yaw + Math.PI / 2) * side * 8.5,
        );
        this.scene.add(tree);
      }
    }
    // 竹林外圈的阔叶树点缀
    const roundTree = pineTree(P.greenDark);
    roundTree.position.set(-24, 0, 20);
    this.scene.add(roundTree);
  }

  /** 河岸卵石 + 草地（实例化低成本点缀；撒在河道两侧，避免水面）。 */
  private buildBankStones(): void {
    this.instanced.push(
      buildBankStones(this.scene, 40, [-30, -13], [-46, 42], 41),
      buildBankStones(this.scene, 40, [13, 30], [-46, 42], 43),
      buildGrassTufts(this.scene, 50, [-30, -14], [-28, 38], 47),
      buildGrassTufts(this.scene, 50, [14, 30], [-30, 40], 53),
      buildGrassTufts(this.scene, 40, [-30, -30], [-48, -26], 59),
    );
  }

  /** 喀斯特峰林：两岸成簇的锥形山体（两色 InstancedMesh）。 */
  private buildPeaks(): void {
    const m = new THREE.Matrix4();
    const colors = [C.peak, C.peak2];
    for (let ci = 0; ci < 2; ci++) {
      const peaks = new THREE.InstancedMesh(GEO.coneGeo, sharedMaterial(`xiajian-peak-${colors[ci]}`, colors[ci]), 26);
      let idx = 0;
      for (let i = 0; i < 13; i++) {
        for (const side of [-1, 1]) {
          const t = (i / 13) * pathLength();
          const p = pathPoint(t);
          const dist = 17 + (i % 4) * 4 + (idx % 3);
          const px = p.x + Math.cos(p.yaw + Math.PI / 2) * side * dist;
          const pz = p.z + Math.sin(p.yaw + Math.PI / 2) * side * dist;
          const h = 7 + (idx % 5) * 2.5;
          m.makeScale(2.6 + (idx % 3), h, 2.6 + (idx % 3));
          m.setPosition(px, h / 2 - 0.4, pz);
          peaks.setMatrixAt(idx, m);
          idx++;
        }
      }
      this.scene.add(peaks);
      this.instanced.push(peaks);
    }
  }

  /** 竹林：竹竿 + 顶部叶丛（两个 InstancedMesh）。 */
  private buildBamboo(): void {
    const groves: Array<[number, number, number]> = [
      // x, z, 根数
      [-16, -30, 40], [14, -12, 36], [-18, 8, 44], [16, 26, 40],
    ];
    let stalkCount = 0;
    for (const [, , n] of groves) stalkCount += n;
    const stalks = new THREE.InstancedMesh(GEO.cylGeo, sharedMaterial('xiajian-bamboo', C.bamboo), stalkCount);
    const leaves = new THREE.InstancedMesh(GEO.coneGeo, sharedMaterial('xiajian-leaf', C.bambooLeaf), stalkCount);
    const m = new THREE.Matrix4();
    let idx = 0;
    // 固定种子撒点（确定性 + 避开河道/结构碰撞盒），竹丛布局可复现、可测试
    groves.forEach(([gx, gz, n], gi) => {
      for (const { x, z, h } of bambooScatter(gx, gz, n, 101 + gi * 37)) {
        m.makeScale(0.09, h, 0.09);
        m.setPosition(x, h / 2, z);
        stalks.setMatrixAt(idx, m);
        m.makeScale(0.55, 1.1, 0.55);
        m.setPosition(x, h, z);
        leaves.setMatrixAt(idx, m);
        idx++;
      }
    });
    this.scene.add(stalks);
    this.scene.add(leaves);
    this.instanced.push(stalks, leaves);
  }

  /** 流河寨：河湾处的吊脚楼寨子。 */
  private buildVillage(): void {
    const hutGeo = buildMergedBoxGeometry([
      { x: 0, y: 1.7, z: 0, sx: 3.4, sy: 2.2, sz: 3.0, color: C.wood },
      { x: 0, y: 3.05, z: 0, sx: 3.9, sy: 0.3, sz: 3.4, color: C.roof },
    ]);
    this.builtGeos.push(hutGeo);
    const spots: Array<[number, number, number]> = [
      [-14, 12, 0.4], [-11, 16, -0.3], [-17.5, 9, 1.1],
    ];
    spots.forEach(([x, z, ry]) => {
      const g = new THREE.Group();
      g.add(meshFromMerged(hutGeo));
      // 吊脚柱
      for (const [ox, oz] of [[-1.2, -1.1], [1.2, -1.1], [-1.2, 1.1], [1.2, 1.1]]) {
        const post = cylMesh(0.12, 0.7, C.woodDark);
        post.position.set(ox, 0.35, oz);
        g.add(post);
      }
      g.position.set(x, 0, z);
      g.rotation.y = ry;
      this.scene.add(g);
    });
    // 寨门木架
    const gate = boxMesh(0.3, 3, 3.6, C.woodDark);
    gate.position.set(-9.5, 1.5, 12);
    this.scene.add(gate);
    const beam = boxMesh(2.6, 0.35, 0.35, C.woodDark);
    beam.position.set(-9.5, 3, 12);
    this.scene.add(beam);
    // 稻田色块
    const field = planeMesh(9, 7, 0xc9b45a);
    field.rotation.x = -Math.PI / 2;
    field.position.set(-22, 0.01, 16);
    this.scene.add(field);
    // 寨子外圈阻挡
    this.colliders.push({ cx: -12.5, cz: 14.5, hx: 4.5, hz: 2.5 });
  }

  /** 对歌台：木台 + 四面亭柱 + 攒尖顶。 */
  private buildStage(): void {
    const platform = boxMesh(5, 0.5, 5, C.wood);
    platform.position.set(13, 0.25, 2);
    this.scene.add(platform);
    const postGeo = cylMesh(0.16, 2.6, C.woodDark);
    for (const [ox, oz] of [[-1.9, -1.9], [1.9, -1.9], [-1.9, 1.9], [1.9, 1.9]]) {
      const post = postGeo.clone();
      post.position.set(13 + ox, 1.55, 2 + oz);
      this.scene.add(post);
    }
    const roof = coneMesh(3.4, 2.2, C.roof);
    roof.rotation.y = Math.PI / 4;
    roof.position.set(13, 3.6, 2);
    this.scene.add(roof);
    const finial = coneMesh(0.22, 0.6, C.woodDark);
    finial.position.set(13, 4.9, 2);
    this.scene.add(finial);
    // 台阶
    const step = boxMesh(2.4, 0.25, 1.2, C.wood);
    step.position.set(13, 0.12, 4.9);
    this.scene.add(step);
    // 台后阻挡
    this.colliders.push({ cx: 13, cz: -0.6, hx: 2.6, hz: 0.6 });
  }

  /** 竹筏：筏身（竹捆）+ 撑筏篙。 */
  private buildRaft(): void {
    const body = buildMergedBoxGeometry([
      { x: 0, y: 0.18, z: 0, sx: 2.2, sy: 0.36, sz: 4.6, color: C.raft },
      { x: 0, y: 0.42, z: 0, sx: 2.4, sy: 0.14, sz: 4.8, color: C.raftDark },
      { x: 0.4, y: 0.62, z: -1.6, sx: 0.14, sy: 0.9, sz: 0.14, color: C.woodDark },
    ]);
    this.builtGeos.push(body);
    this.raftGroup.add(meshFromMerged(body));
    this.scene.add(this.raftGroup);
  }

  private buildNPCs(): void {
    const geos = [
      buildHumanoidGeo(C.shirtA, 0x4a3a2a, 0x2a221a, 0xe8c8a8, { hat: 0xb8a06a, sash: 0x6a4527, hairStyle: 'crop', frame: 'tall', prop: 'basket' }), // 周大哥：斗笠 + 腰带 + 渔篓
      buildHumanoidGeo(C.shirtB, 0x5a4a3a, 0x3a2a1a, 0xd8b898, { headscarf: 0xd05a3a, sash: 0xa83c2c, hairStyle: 'long', frame: 'slim', prop: 'gourd' }), // 阿妹：红头巾 + 水葫芦
    ];
    const spots: Array<[number, number, number]> = [
      [3, -43, Math.PI / 2],
      [-7, 13.5, 0.5],
    ];
    geos.forEach((geo, i) => {
      this.builtGeos.push(geo);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, humanoidMaterial()));
      g.position.set(spots[i][0], 0, spots[i][1]);
      g.rotation.y = spots[i][2];
      this.scene.add(g);
      this.npcGroups.push(g);
    });
  }

  private registerInteractions(): void {
    const defs: InteractDef[] = [
      { id: 'npc-zhougong', label: '周大哥', x: 3, z: -43, radius: 2.6, kind: 'npc' },
      { id: 'npc-amiu', label: '寨里阿妹', x: -7, z: 13.5, radius: 2.6, kind: 'npc' },
      { id: 'raft', label: '登上竹筏', x: 0, z: -46, radius: 3.2, kind: 'raft' },
      { id: 'song-verse-2', label: '对歌台下的纸条', x: 13, z: 5, radius: 2.6, kind: 'collect' },
      { id: 'song-verse-3', label: '流河寨屋檐的纸条', x: -13, z: 12, radius: 2.6, kind: 'collect' },
      { id: 'stage', label: '对歌台', x: 13, z: 0.5, radius: 2.8, kind: 'song' },
      { id: 'village', label: '流河寨打卡', x: -9.5, z: 12, radius: 2.6, kind: 'checkin' },
    ];
    for (const d of defs) this.interactions.register(d);
    this.raftDef = this.interactions.defsOf().find((d) => d.id === 'raft')!;
    for (const c of this.colliders) this.player.addCollider(c);
  }

  /** 天空云：公共云层（buildCloudGroup），缓慢漂移。 */
  private buildClouds(): void {
    const clouds = buildCloudGroup(3);
    this.builtGeos.push(clouds.geo);
    this.cloudGroup = clouds.group;
    this.scene.add(this.cloudGroup);
  }

}