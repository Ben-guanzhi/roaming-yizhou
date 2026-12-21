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
  planeMesh, pineTree, buildGrassTufts, buildSkyDome, buildCloudGroup, type BoxPart,
} from '../core/assets';
import { P, GROUND_WARM, FOG_SKY, SKY_TOP_WARM, SKY_MID_WARM } from '../core/palette';
import { buildHumanoidGeo, humanoidMaterial } from '../core/humanoid';
import type { SceneModule, SceneContext } from '../core/sceneManager';
import type { Player } from '../player/player';
import { InteractionRegistry } from '../interactions/registry';
import type { InteractDef, Collider } from '../core/types';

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

export class SipailouScene implements SceneModule {
  readonly id = '四牌楼老城';
  readonly scene = new THREE.Scene();
  readonly interactions = new InteractionRegistry();
  private colliders: Collider[] = [];
  private builtGeos: THREE.BufferGeometry[] = [];
  private npcGroups: THREE.Group[] = [];
  private cloudGroup = new THREE.Group();
  private instanced: THREE.InstancedMesh[] = [];
  private player!: Player;

  create(ctx: SceneContext): void {
    this.player = ctx.player;
    this.player.clearColliders();
    this.colliders.length = 0;
    this.builtGeos.length = 0;

    this.buildLighting();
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
  }

  update(_dt: number): void {
    const t = performance.now() / 1000;
    // 云缓慢漂移
    this.cloudGroup.position.x = Math.sin(t * 0.02) * 8;
    // NPC 待机呼吸（错相位，避免同步机械感）
    this.npcGroups.forEach((g, i) => {
      g.position.y = Math.sin(t * 1.6 + i * 2.1) * 0.03;
    });
  }

  dispose(_ctx: SceneContext): void {
    for (const g of this.builtGeos) g.dispose();
    this.builtGeos.length = 0;
    for (const im of this.instanced) {
      this.scene.remove(im);
      im.dispose();
    }
    this.instanced.length = 0;
    this.colliders.length = 0;
    this.interactions.clear();
    while (this.scene.children.length > 0) {
      this.scene.remove(this.scene.children[0]);
    }
    this.player.clearColliders();
  }

  get collidersOf(): readonly Collider[] {
    return this.colliders;
  }

  private buildLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xdcecf5, 0x8a7a5a, 0.9));
    const sun = new THREE.DirectionalLight(0xfff2d8, 0.85);
    sun.position.set(30, 50, 10);
    this.scene.add(sun);
    this.scene.fog = new THREE.Fog(FOG_SKY, 40, 130);
    // 天空穹顶（顶点色渐变，不受雾染）
    const sky = buildSkyDome(SKY_TOP_WARM, FOG_SKY, SKY_MID_WARM);
    this.builtGeos.push(sky.geometry);
    this.scene.add(sky);
    const clouds = buildCloudGroup(11);
    this.builtGeos.push(clouds.geo);
    this.cloudGroup = clouds.group;
    this.scene.add(this.cloudGroup);
  }

  private buildGround(): void {
    const ground = planeMesh(120, 120, C.ground);
    ground.position.y = -0.02;
    this.scene.add(ground);
    const roadV = planeMesh(10, 120, C.road);
    roadV.position.y = -0.01;
    this.scene.add(roadV);
    const roadH = planeMesh(120, 10, C.road);
    roadH.rotation.x = -Math.PI / 2;
    roadH.position.y = -0.01;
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
      // 四面墙：门洞宽 4（居中），两侧各留 5 段墙
      { x: -S, y: 3, z: -(S - 1.5), sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: S, y: 3, z: -(S - 1.5), sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: -S, y: 3, z: S - 1.5, sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: S, y: 3, z: S - 1.5, sx: 1.2, sy: 5, sz: 9, color: C.wallStone },
      { x: -(S - 1.5), y: 3, z: -S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: S - 1.5, y: 3, z: -S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: -(S - 1.5), y: 3, z: S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
      { x: S - 1.5, y: 3, z: S, sx: 9, sy: 5, sz: 1.2, color: C.wallStone2 },
    ]);
    this.builtGeos.push(geo);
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
    this.builtGeos.push(deck);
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
    this.builtGeos.push(roof);
    this.scene.add(meshFromMerged(roof));

    // 四向匾额（合并在一块几何体内）
    const plaques = buildMergedBoxGeometry([
      { x: 0, y: 5.35, z: S + 0.08, sx: 3.2, sy: 0.7, sz: 0.12, color: C.sign },
      { x: 0, y: 5.35, z: -(S + 0.08), sx: 3.2, sy: 0.7, sz: 0.12, color: C.sign },
      { x: S + 0.08, y: 5.35, z: 0, sx: 0.12, sy: 0.7, sz: 3.2, color: C.sign },
      { x: -(S + 0.08), y: 5.35, z: 0, sx: 0.12, sy: 0.7, sz: 3.2, color: C.sign },
      { x: 0, y: 5.8, z: S + 0.1, sx: 3.4, sy: 0.12, sz: 0.14, color: C.red },
      { x: 0, y: 5.8, z: -(S + 0.1), sx: 3.4, sy: 0.12, sz: 0.14, color: C.red },
      { x: S + 0.1, y: 5.8, z: 0, sx: 0.14, sy: 0.12, sz: 3.4, color: C.red },
      { x: -(S + 0.1), y: 5.8, z: 0, sx: 0.14, sy: 0.12, sz: 3.4, color: C.red },
    ]);
    this.builtGeos.push(plaques);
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
    this.builtGeos.push(bodyGeo);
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
      this.builtGeos.push(geo);
      const g = new THREE.Group();
      const m = new THREE.Mesh(geo, humanoidMaterial());
      g.add(m);
      g.position.set(positions[i][0], 0, positions[i][1]);
      g.rotation.y = positions[i][2];
      this.scene.add(g);
      this.npcGroups.push(g);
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

  /** 远景：会仙山（北）+ 龙江（西）。 */
  /** 街边空地草簇。 */
  private buildGrass(): void {
    this.instanced.push(
      buildGrassTufts(this.scene, 90, [-30, 30], [-32, 32], 11),
      buildGrassTufts(this.scene, 40, [-34, -20], [-34, -22], 23),
      buildGrassTufts(this.scene, 40, [20, 34], [22, 34], 31),
    );
  }

  /** 街边行道树（低模松树，稀疏点缀）。 */
  private buildTrees(): void {
    // 树种在牌楼与商铺之间的四个街角，避开道路与建筑 footprint。
    const spots: Array<[number, number]> = [
      [16, 16], [-16, 16], [16, -16], [-16, -16],
    ];
    spots.forEach(([x, z], i) => {
      const tree = pineTree(i % 2 ? P.greenDark : P.green);
      tree.position.set(x, 0, z);
      tree.rotation.y = i * 1.3;
      this.scene.add(tree);
    });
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
    this.builtGeos.push(mg);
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
      { id: 'pavilion', label: '四牌楼打卡', x: 0, z: 8.4, radius: 2.2, kind: 'checkin' },
    ];
    for (const d of defs) this.interactions.register(d);
    for (const c of this.colliders) this.player.addCollider(c);
  }
}