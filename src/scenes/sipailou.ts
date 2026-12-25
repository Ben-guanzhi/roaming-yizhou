/**
 * 场景：四牌楼老城
 * 十字路口中心的四牌楼（四向门洞可穿行）、老街商铺、三名居民 NPC、
 * 彩调锣鼓触发点、会仙山 / 龙江远景意象。
 * 任务「四门寻声」：南门阿婆 → 东门掌柜 → 北门茶摊姑娘 → 街心锣鼓拼旋律。
 *
 * 注：场景为受宜州文化启发的游戏化创作，非精确测绘复刻。
 */
import * as THREE from 'three';
import {
  buildMergedBoxGeometry, meshFromMerged, boxMesh, cylMesh, sphereMesh,
  planeMesh, buildGrassTufts, buildPineTreeInstances, type BoxPart,
} from '../core/assets';
import { P, GROUND_WARM, FOG_SKY, SKY_TOP_WARM, SKY_MID_WARM } from '../core/palette';
import { buildHumanoidGeo } from '../core/humanoid';
import { SceneBase, type SceneEnv } from '../core/sceneBase';
import type { SceneContext } from '../core/sceneManager';
import { makeInteractStrategy, stageDialogId } from '../interactions/strategies';
import { CHECKIN_LABELS } from '../data/scenes';
import type { InteractDef } from '../core/types';

/** 调色板（全场景统一暖灰红） */
const C = {
  ground: GROUND_WARM,
  road: 0xa89b82,
  wallStone: P.wall,
  wallStone2: P.wallDark,
  roof: P.roof,
  roofDark: P.roofDark,
  wood: P.wood,
  woodDark: P.woodDark,
  red: P.red,
  pavilionStone: 0xa89b88,
  sign: P.sign,
  npcA: 0x4a7d8c,
  npcB: 0x8a5a34,
  npcC: 0xa84a4a,
  mountain: 0x7d9a8c,
  river: P.water,
  lantern: P.lantern,
};

/** 人形 NPC：共用 core/humanoid（带手臂/鞋/五官的比例人形）。 */

/** 场景环境参数（暖色午后）。 */
const ENV: SceneEnv = {
  fogNear: 40,
  fogFar: 130,
  fogColor: FOG_SKY,
  skyTop: SKY_TOP_WARM,
  skyMid: SKY_MID_WARM,
  hemi: { sky: 0xdcecf5, ground: 0x8a7a5a, intensity: 0.9 },
  sun: { color: 0xfff2d8, intensity: 0.85, pos: [30, 50, 10] },
  cloudCount: 6,
  cloudSeed: 11,
};

export class SipailouScene extends SceneBase {
  readonly sceneKey = 'sipailou';
  readonly title = '四牌楼老城';

  create(ctx: SceneContext): void {
    this.init(ctx);
    this.interactions.bindStrategy(makeInteractStrategy(stageDialogId(this.sceneKey)));
    this.buildLighting(ENV);
    this.buildGround();
    this.buildPavilion();
    this.buildStreets();
    this.buildNPCs();
    this.buildDistantViews();
    this.buildTrees();
    this.buildGrass();
    this.registerInteractions();
    // 出生点在牌楼南侧的路上：相机在身后，正对牌楼与南门街景，开局视野不被屋顶遮住。
    ctx.player.teleport(0, 22);
    ctx.player.setWorldBoundaryColliders({ minX: -55, maxX: 55, minZ: -55, maxZ: 55 });
  }

  update(_dt: number): void {
    this.animateShared(performance.now() / 1000);
  }

  dispose(_ctx: SceneContext): void {
    this.disposeCore();
  }

  private buildGround(): void {
    const ground = planeMesh(120, 120, C.ground);
    ground.position.y = -0.02;
    this.scene.add(ground);
    // 路面高于地面(-0.02)，两条路错开 0.004 避免十字共面 z-fighting
    const roadV = planeMesh(10, 120, C.road);
    roadV.position.y = -0.012;
    this.scene.add(roadV);
    const roadH = planeMesh(120, 10, C.road);
    roadH.position.y = -0.008;
    this.scene.add(roadH);
  }

  /** 牌楼：十字路口中心，四向门洞真实可穿行（碰撞体只挡墙体）。 */
  private buildPavilion(): void {
    const S = 14; // 半宽
    const geo = buildMergedBoxGeometry([
      { x: -S, y: 0.4, z: -S, sx: 3, sy: 0.8, sz: 3, color: C.pavilionStone },
      { x: S, y: 0.4, z: -S, sx: 3, sy: 0.8, sz: 3, color: C.pavilionStone },
      { x: -S, y: 0.4, z: S, sx: 3, sy: 0.8, sz: 3, color: C.pavilionStone },
      { x: S, y: 0.4, z: S, sx: 3, sy: 0.8, sz: 3, color: C.pavilionStone },
      // 四面墙：门洞居中，开口宽 16（每侧一段长 9 的墙，中心 ±(S-1.5)=±12.5，内缘 ±8；
      // 碰撞体 hx/hz=4.7 → 间隙 15.6，四向可穿行）
      { x: -S, y: 3, z: -(S - 1.5), sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: S, y: 3, z: -(S - 1.5), sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: -S, y: 3, z: S - 1.5, sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: S, y: 3, z: S - 1.5, sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: -(S - 1.5), y: 3, z: -S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: S - 1.5, y: 3, z: -S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: -(S - 1.5), y: 3, z: S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: S - 1.5, y: 3, z: S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
    ]);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));

    // 碰撞体：四角墩 + 墙段（门洞留空 → 四个方向可穿行）
    this.colliders.push(
      { cx: -S, cz: -S, hx: 1.9, hz: 1.9 },
      { cx: S, cz: -S, hx: 1.9, hz: 1.9 },
      { cx: -S, cz: S, hx: 1.9, hz: 1.9 },
      { cx: S, cz: S, hx: 1.9, hz: 1.9 },
    );
    for (const sx of [-S, S]) {
      this.colliders.push({ cx: sx, cz: -(S - 1.5), hx: 0.9, hz: 4.7 });
      this.colliders.push({ cx: sx, cz: S - 1.5, hx: 0.9, hz: 4.7 });
    }
    for (const sz of [-S, S]) {
      this.colliders.push({ cx: -(S - 1.5), cz: sz, hx: 4.7, hz: 0.9 });
      this.colliders.push({ cx: S - 1.5, cz: sz, hx: 4.7, hz: 0.9 });
    }

    // 斗拱层 + 四披坡顶
    const deck = buildMergedBoxGeometry([
      { x: 0, y: 6.4, z: 0, sx: S * 2 + 1, sy: 0.5, sz: S * 2 + 1, color: C.woodDark },
      { x: 0, y: 6.7, z: 0, sx: S * 2 + 1.6, sy: 0.3, sz: S * 2 + 1.6, color: C.red },
    ]);
    this.registerGeo(deck);
    this.scene.add(meshFromMerged(deck));
    const roof = buildMergedBoxGeometry([
      { x: 0, y: 8.2, z: 0, sx: S * 2 + 3, sy: 0.4, sz: 10, color: C.roofDark },
      { x: 0, y: 8.2, z: 0, sx: 10, sy: 0.4, sz: S * 2 + 3, color: C.roof },
      // 屋脊四端的简化吻兽
      { x: 0, y: 8.75, z: -(S + 1.2), sx: 0.34, sy: 0.7, sz: 0.34, color: C.roofDark },
      { x: 0, y: 8.75, z: S + 1.2, sx: 0.34, sy: 0.7, sz: 0.34, color: C.roofDark },
      { x: -(S + 1.2), y: 8.75, z: 0, sx: 0.34, sy: 0.7, sz: 0.34, color: C.roofDark },
      { x: S + 1.2, y: 8.75, z: 0, sx: 0.34, sy: 0.7, sz: 0.34, color: C.roofDark },
    ]);
    this.registerGeo(roof);
    this.scene.add(meshFromMerged(roof));

    // 四向匾额（合并在一块几何体内）+ 悬挑托架（连接匾额与斗拱层，消灭悬空）
    const plaques = buildMergedBoxGeometry([
      { x: 0, y: 5.35, z: S + 0.08, sx: 3.2, sy: 0.7, sz: 0.12, color: C.sign },
      { x: 0, y: 5.35, z: -(S + 0.08), sx: 3.2, sy: 0.7, sz: 0.12, color: C.sign },
      { x: S + 0.08, y: 5.35, z: 0, sx: 0.12, sy: 0.7, sz: 3.2, color: C.sign },
      { x: -(S + 0.08), y: 5.35, z: 0, sx: 0.12, sy: 0.7, sz: 3.2, color: C.sign },
      { x: 0, y: 5.8, z: S + 0.1, sx: 3.4, sy: 0.12, sz: 0.14, color: C.red },
      { x: 0, y: 5.8, z: -(S + 0.1), sx: 3.4, sy: 0.12, sz: 0.14, color: C.red },
      { x: S + 0.1, y: 5.8, z: 0, sx: 0.14, sy: 0.12, sz: 3.4, color: C.red },
      { x: -(S + 0.1), y: 5.8, z: 0, sx: 0.14, sy: 0.12, sz: 3.4, color: C.red },
      // 托架：匾额顶（5.7）→ 斗拱层底（6.15）
      { x: -1.2, y: 5.9, z: S + 0.08, sx: 0.2, sy: 0.5, sz: 0.14, color: C.woodDark },
      { x: 1.2, y: 5.9, z: S + 0.08, sx: 0.2, sy: 0.5, sz: 0.14, color: C.woodDark },
      { x: -1.2, y: 5.9, z: -(S + 0.08), sx: 0.2, sy: 0.5, sz: 0.14, color: C.woodDark },
      { x: 1.2, y: 5.9, z: -(S + 0.08), sx: 0.2, sy: 0.5, sz: 0.14, color: C.woodDark },
      { x: S + 0.08, y: 5.9, z: -1.2, sx: 0.14, sy: 0.5, sz: 0.2, color: C.woodDark },
      { x: S + 0.08, y: 5.9, z: 1.2, sx: 0.14, sy: 0.5, sz: 0.2, color: C.woodDark },
      { x: -(S + 0.08), y: 5.9, z: -1.2, sx: 0.14, sy: 0.5, sz: 0.2, color: C.woodDark },
      { x: -(S + 0.08), y: 5.9, z: 1.2, sx: 0.14, sy: 0.5, sz: 0.2, color: C.woodDark },
    ]);
    this.registerGeo(plaques);
    this.scene.add(meshFromMerged(plaques));

    // 红漆木柱（四门洞两侧）
    for (const [px, pz] of [
      [-S + 3, -S + 6], [S - 3, -S + 6], [-S + 3, S - 6], [S - 3, S - 6],
      [-(S - 6), -S + 3], [S - 6, -S + 3], [-(S - 6), S - 3], [S - 6, S - 3],
    ]) {
      const col = cylMesh(0.35, 6, C.red);
      col.position.set(px, 3, pz);
      this.scene.add(col);
    }
  }

  /** 老街：四条路的商铺（统一 builder，碰撞体按 AABB 近似）。 */
  private buildStreets(): void {
    // 商铺全部退到路缘外侧（纵向路 x=±9、横向路 z=±9），门面朝向路面。
    // 不能让商铺占据路中央，否则道路被堵、路边 NPC 也进不去。
    const shops: Array<[number, number, number, number]> = [
      [9, 16, -Math.PI / 2, 0], [-9, 24, Math.PI / 2, 1],
      [9, -16, -Math.PI / 2, 0], [-9, -24, Math.PI / 2, 1],
      [16, 9, Math.PI, 2], [24, -9, 0, 2],
      [-16, 9, Math.PI, 0], [-24, -9, 0, 1],
    ];
    for (const [x, z, rot, ci] of shops) this.buildShop(x, z, rot, ci);
  }

  private buildShop(x: number, z: number, rotY: number, colorIdx: number): void {
    const wallColors = [C.wallStone, 0xb0a694, 0xa89b88];
    const bodyGeo = buildMergedBoxGeometry([
      { x: 0, y: 1.8, z: 0, sx: 7, sy: 3.6, sz: 5.4, color: wallColors[colorIdx % 3] },
      { x: 0, y: 3.9, z: 0, sx: 7.4, sy: 0.3, sz: 5.8, color: C.roofDark },
    ]);
    this.registerGeo(bodyGeo);
    const g = new THREE.Group();
    g.add(meshFromMerged(bodyGeo));
    const sign = boxMesh(2.6, 0.7, 0.15, C.sign);
    sign.position.set(0, 3.1, 2.75);
    g.add(sign);
    const winA = boxMesh(1.2, 0.9, 0.1, C.woodDark);
    winA.position.set(1.6, 2.6, 2.75);
    g.add(winA);
    const winB = winA.clone();
    winB.position.x = -1.6;
    g.add(winB);
    const lantern = sphereMesh(0.28, C.lantern);
    lantern.position.set(-2.9, 2.6, 2.7);
    g.add(lantern);
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.scene.add(g);
    this.colliders.push({ cx: x, cz: z, hx: 3.6, hz: 3.0 });
  }

  private buildNPCs(): void {
    const geos = [
      buildHumanoidGeo(C.npcA, 0x5a4a3a, 0x2a221a, 0xe8c8a8, { headscarf: 0xe8e0d0, vest: 0x9a6a3a, apron: 0xc9b48a, hairStyle: 'bun', frame: 'stout' }), // 南门阿婆：头巾 + 坎肩 + 围裙 + 发髻 + 壮实
      buildHumanoidGeo(C.npcB, 0x8a8a8a, 0x4a3a2a, 0xd8b898, { hat: 0x4a3a2a, vest: 0x3a2a2a, sash: 0x6a4527, hairStyle: 'crop', prop: 'pipe' }), // 东门掌柜：布帽 + 坎肩 + 腰带 + 烟杆
      buildHumanoidGeo(C.npcC, 0x7d9a8c, 0x5a4a3a, 0xe8c8a8, { hat: 0xc9a06a, apron: 0xd8c8a8, hairStyle: 'bun', frame: 'slim', prop: 'basket' }), // 北门茶摊姑娘：草帽 + 围裙 + 发髻 + 茶篓
    ];
    const positions: Array<[number, number, number]> = [
      [0, 18, Math.PI], [17, 2, -Math.PI / 2], [-2, -17, 0],
    ];
    geos.forEach((geo, i) => {
      this.addNpc(geo, positions[i][0], positions[i][1], positions[i][2]);
      if (i === 2) {
        // 茶摊
        const stall = boxMesh(2.2, 0.9, 1.4, C.wood);
        stall.position.set(positions[i][0] + 2.4, 0.45, positions[i][1]);
        this.scene.add(stall);
        const canopy = boxMesh(2.6, 0.15, 1.8, C.red);
        canopy.position.set(positions[i][0] + 2.4, 1.7, positions[i][1]);
        this.scene.add(canopy);
      }
    });
  }

  /** 街边空地草簇（低画质密度减半，P2-5）。 */
  private buildGrass(): void {
    this.registerQualityDensity(
      buildGrassTufts(this.scene, 90, [-30, 30], [-32, 32], 11),
    );
    this.registerQualityDensity(
      buildGrassTufts(this.scene, 40, [-34, -20], [-34, -22], 23),
    );
    this.registerQualityDensity(
      buildGrassTufts(this.scene, 40, [20, 34], [22, 34], 31),
    );
  }

  /** 街边行道树（低模松树，稀疏点缀；实例化合并为 2 个 Draw Call）。 */
  private buildTrees(): void {
    // 树种在牌楼与商铺之间的四个街角，避开道路与建筑 footprint。
    const spots: Array<[number, number]> = [
      [16, 16], [-16, 16], [16, -16], [-16, -16],
    ];
    const { trunks, canopies } = buildPineTreeInstances(
      this.scene,
      spots.map(([x, z], i) => ({ x, z, rotY: i * 1.3, color: i % 2 ? P.greenDark : P.green })),
    );
    this.registerInstanced(trunks);
    this.registerInstanced(canopies);
  }

  private buildDistantViews(): void {
    const mountainParts: BoxPart[] = [];
    for (let i = 0; i < 7; i++) {
      const w = 26 - i * 2.4;
      mountainParts.push({
        x: -60 + i * 18, y: 8 + (i % 3) * 3, z: -150,
        sx: w, sy: 12 + (i % 3) * 5, sz: 10, color: i % 2 ? C.mountain : 0x8aa896,
      });
    }
    const mg = buildMergedBoxGeometry(mountainParts);
    this.registerGeo(mg);
    this.scene.add(meshFromMerged(mg));
    const river = planeMesh(10, 160, C.river);
    river.rotation.x = -Math.PI / 2;
    river.position.set(-140, 0.01, 0);
    this.scene.add(river);
  }

  private registerInteractions(): void {
    const defs: InteractDef[] = [
      { id: 'npc-south', label: '南门阿婆', x: 0, z: 18, radius: 2.6, kind: 'npc' },
      { id: 'npc-east', label: '杂货铺掌柜', x: 17, z: 2, radius: 2.6, kind: 'npc' },
      { id: 'npc-north', label: '茶摊姑娘', x: -2, z: -17, radius: 2.6, kind: 'npc' },
      { id: 'stage', label: '彩调锣鼓点', x: 7, z: 7, radius: 2.8, kind: 'perform' },
      { id: 'pavilion', label: `${CHECKIN_LABELS.pavilion}打卡`, x: 0, z: 8.4, radius: 2.2, kind: 'checkin' },
    ];
    for (const d of defs) this.interactions.register(d);
    for (const c of this.colliders) this.player.addCollider(c);
  }
}