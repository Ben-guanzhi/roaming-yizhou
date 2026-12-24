/**
 * 场景：怀远古镇
 * 主骑楼街（柱廊可穿行）、支巷、5+ 商铺、古码头、彩调小舞台、小吃摊。
 * 任务「怀远寻味」：豆腐圆婆婆 → 收集牛肉条/马打滚/豆腐圆 → 彩调舞台领印。
 *
 * 注：受宜州怀远文化启发的游戏化创作，商号为虚构，非真实品牌；非精确测绘复刻。
 */
import * as THREE from 'three';
import {
  buildMergedBoxGeometry, meshFromMerged, boxMesh, cylMesh,
  planeMesh, torusMesh, GEO, waterMaterial, tickWaterFlow, sharedMaterial,
  buildGrassTufts, buildPineTreeInstances, type BoxPart,
} from '../core/assets';
import { P, GROUND_WARM, FOG_SKY, SKY_TOP_WARM, SKY_MID_WARM } from '../core/palette';
import { buildHumanoidGeo } from '../core/humanoid';
import { SceneBase, type SceneEnv } from '../core/sceneBase';
import type { SceneContext } from '../core/sceneManager';
import { makeInteractStrategy, stageDialogId } from '../interactions/strategies';
import { CHECKIN_LABELS } from '../data/scenes';
import type { InteractDef } from '../core/types';

/** 怀远调色板：青砖、黑瓦、白墙、木色招牌、暖黄灯光（公共色引用全局调色板） */
const C = {
  ground: GROUND_WARM,
  pavement: 0xc9bfa8,
  brick: 0x8a94a0,
  brick2: 0x7a8490,
  whiteWall: 0xe8e4da,
  roof: P.roofDark,
  roof2: 0x2e2e32,
  wood: P.wood,
  woodDark: P.woodDark,
  sign: P.wood,
  lantern: P.lanternWarm,
  river: P.water,
  dock: 0x9a8468,
  stageRed: P.red,
  stageBackdrop: P.wood,
  npcA: 0x4a7d8c,
  npcB: 0x8a5a34,
};

// 商铺/柱廊耦合常数（P3 魔法数字集中：碰撞体与交互站位必须同口径）
const ARCADE_COL_X = 4.3;   // 柱廊柱 x
const SHOP_HX = 4.3;       // 商铺碰撞体半宽（x）
const SHOP_HZ = 4.8;       // 商铺碰撞体半深（z）
const SHOP_FRONT_X = 4.8;  // 商铺打卡站位 x（门面/柱廊侧，玩家可达最大 ±4.75）

/** 商铺体块 + 坡屋顶 + 骑楼雨棚，一次合并；同时给出石阶的局部碰撞盒以便与可见几何同源。 */
function shopGeoParts(w: number, d: number, brick: number): {
  body: BoxPart[];
  roof: BoxPart[];
  stepCollider: { zOffset: number; hx: number; hz: number };
} {
  const body: BoxPart[] = [
    { x: 0, y: 2.2, z: 0, sx: w, sy: 4.4, sz: d, color: brick },
    { x: 0, y: 4.45, z: 0, sx: w + 0.3, sy: 0.5, sz: d + 0.3, color: C.whiteWall }, // 檐口白线
    { x: 0, y: 4.55, z: 0, sx: w + 0.3, sy: 0.15, sz: d + 0.3, color: C.roof }, // 压顶
    // 骑楼雨棚（街面一侧）
    { x: 0, y: 4.15, z: 0, sx: w, sy: 0.3, sz: 2.2, color: C.roof2 },
    // 二层窗带
    { x: 0, y: 3.6, z: 0, sx: w - 0.6, sy: 0.9, sz: d - 0.6, color: C.woodDark },
    // 门口石阶（面街方向 -Z 两级）
    { x: 0, y: 0.15, z: -(d / 2 + 0.7), sx: w - 0.8, sy: 0.3, sz: 1.1, color: 0x9a9184 },
    { x: 0, y: 0.07, z: -(d / 2 + 1.3), sx: w - 0.4, sy: 0.14, sz: 1.1, color: 0x8a8174 },
  ];
  const roof: BoxPart[] = [
    { x: 0, y: 5.5, z: 0, sx: w + 1.2, sy: 0.4, sz: d + 1.2, color: C.roof },
    { x: 0, y: 5.9, z: 0, sx: w + 0.4, sy: 0.3, sz: d + 0.4, color: C.roof2 },
  ];
  // 两级石阶并集：z ∈ [-(d/2+1.85), -(d/2+0.15)]，x 半宽 (w-0.4)/2
  const stepCollider = { zOffset: -(d / 2 + 1.0), hx: (w - 0.4) / 2, hz: 0.85 };
  return { body, roof, stepCollider };
}

/** 人形 NPC 共用 core/humanoid（带手臂/鞋/五官）。 */

/** 小吃摊：台子 + 雨棚 + 蒸笼样圆柱。 */
function snackStallGeo(): THREE.BufferGeometry {
  return buildMergedBoxGeometry([
    { x: 0, y: 0.55, z: 0, sx: 2.4, sy: 1.1, sz: 1.2, color: C.wood },
    { x: 0, y: 1.5, z: -0.4, sx: 2.8, sy: 0.14, sz: 1.6, color: C.stageRed },
    { x: -0.7, y: 1.35, z: 0.2, sx: 0.6, sy: 0.55, sz: 0.6, color: C.whiteWall },
    { x: 0.7, y: 1.35, z: 0.2, sx: 0.6, sy: 0.55, sz: 0.6, color: C.whiteWall },
  ]);
}

/** 场景环境参数（青砖灰瓦的阴天漫射）。 */
const ENV: SceneEnv = {
  fogNear: 45,
  fogFar: 140,
  fogColor: FOG_SKY,
  skyTop: SKY_TOP_WARM,
  skyMid: SKY_MID_WARM,
  hemi: { sky: 0xdcecf5, ground: 0x8a7a5a, intensity: 0.85 },
  sun: { color: 0xfff2d8, intensity: 0.8, pos: [20, 40, -10] },
  cloudCount: 6,
  cloudSeed: 17,
};

export class HuaiyuanScene extends SceneBase {
  readonly sceneKey = 'huaiyuan';
  readonly title = '怀远古镇';
  private waterGeo: THREE.BufferGeometry | null = null;
  /** 小吃摊共用几何（支巷两摊 + 婆婆摊，构建期一次生成，dispose 统一释放）。 */
  private snackStallSharedGeo: THREE.BufferGeometry | null = null;

  create(ctx: SceneContext): void {
    this.init(ctx);
    this.interactions.bindStrategy(makeInteractStrategy(stageDialogId(this.sceneKey)));
    this.buildLighting(ENV);
    this.buildGround();
    this.buildArcadeStreet();
    this.buildBackCourtyards();
    this.buildWharf();
    this.buildStage();
    this.buildNPCs();
    this.buildDistantViews();
    this.buildTrees();
    this.buildGrass();
    this.registerInteractions();
    ctx.player.teleport(0, 30);
    ctx.player.setWorldBoundaryColliders({ minX: -105, maxX: 105, minZ: -105, maxZ: 105 });
  }

  update(_dt: number): void {
    const t = performance.now() / 1000;
    this.animateShared(t);
    // 水面纹理流动（全局推进）
    tickWaterFlow(_dt);
    // 河面起伏（远处龙江意象；低画质跳过顶点动画，P2-5）
    if (this.waterGeo && this.quality === 'high') {
      const pos = this.waterGeo.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i);
        const y = pos.getY(i);
        pos.setZ(i, Math.sin(x * 0.15 + t * 1.2) * 0.12 + Math.cos(y * 0.12 + t * 0.9) * 0.12);
      }
      pos.needsUpdate = true;
    }
  }

  dispose(_ctx: SceneContext): void {
    this.waterGeo = null;
    this.snackStallSharedGeo = null;
    this.disposeCore();
  }

  private buildGround(): void {
    const ground = planeMesh(220, 220, C.ground);
    ground.position.y = -0.02;
    this.scene.add(ground);
    // 主街石板路
    const pav = planeMesh(9, 96, C.pavement);
    pav.position.y = -0.01;
    this.scene.add(pav);
    // 支巷小径
    for (const z of [-20, 8]) {
      const path = planeMesh(4.5, 14, 0xbfb49c);
      path.position.set(0, -0.005, z);
      this.scene.add(path);
    }
  }

  /**
   * 骑楼主街：两侧商铺 + 柱廊。
   * 柱廊条带（|x| < 4）无碰撞 —— 真实可穿行；商铺本体在 |x| > 5.5 才阻挡。
   */
  private buildArcadeStreet(): void {
    const westShops = [-27, -13, 1, 15, 29];
    const eastShops = [-27, -5, 21, 33];
    westShops.forEach((z, i) => this.buildShop(-9.5, z, i % 3 === 1 ? C.brick2 : C.brick));
    eastShops.forEach((z, i) => this.buildShop(9.5, z, i % 3 === 1 ? C.brick2 : C.brick));
    this.buildColumns();
  }

  /** 柱廊柱（InstancedMesh，不参与碰撞 → 柱廊空间可穿行）。 */
  private buildColumns(): void {
    const zList: number[] = [];
    for (let z = -34; z <= 34; z += 4) zList.push(z);
    const count = zList.length * 2;
    const cols = new THREE.InstancedMesh(GEO.cylGeo, sharedMaterial(`huaiyuan-col-${C.brick2}`, C.brick2), count);
    const m = new THREE.Matrix4();
    let idx = 0;
    for (const z of zList) {
      for (const x of [-ARCADE_COL_X, ARCADE_COL_X]) {
        m.makeTranslation(x, 2.1, z);
        cols.setMatrixAt(idx++, m);
      }
    }
    this.scene.add(cols);
    this.registerInstanced(cols);

    // 暖黄灯笼（InstancedMesh）
    const lanterns = new THREE.InstancedMesh(GEO.sphereGeo, sharedMaterial(`huaiyuan-lantern-${C.lantern}`, C.lantern), 8);
    idx = 0;
    for (const z of [-26, -10, 6, 22]) {
      for (const x of [-3.6, 3.6]) {
        m.makeTranslation(x, 3.6, z);
        lanterns.setMatrixAt(idx++, m);
      }
    }
    this.scene.add(lanterns);
    this.registerInstanced(lanterns);
  }

  private buildShop(cx: number, cz: number, brick: number): void {
    const { body, roof, stepCollider } = shopGeoParts(7.5, 9, brick);
    const bodyGeo = buildMergedBoxGeometry(body);
    const roofGeo = buildMergedBoxGeometry(roof);
    this.registerGeo(bodyGeo);
    this.registerGeo(roofGeo);
    const g = new THREE.Group();
    g.add(meshFromMerged(bodyGeo));
    g.add(meshFromMerged(roofGeo));
    // 木色招牌（面街）
    const sign = boxMesh(2.8, 0.8, 0.15, C.sign);
    sign.position.set(0, 3.4, cx > 0 ? -4.7 : 4.7);
    g.add(sign);
    // 檐下木格窗（暖黄灯光）
    const win = boxMesh(1.0, 1.4, 0.12, C.lantern);
    win.position.set(1.6, 3.2, cx > 0 ? -4.65 : 4.65);
    g.add(win);
    const win2 = win.clone();
    win2.position.x = -1.6;
    g.add(win2);
    // 门面开洞感：门口暗色框
    const door = boxMesh(1.6, 2.6, 0.1, C.woodDark);
    door.position.set(0, 1.3, cx > 0 ? -4.68 : 4.68);
    g.add(door);
    g.position.set(cx, 0, cz);
    g.rotation.y = cx > 0 ? Math.PI : 0;
    this.scene.add(g);
    // 商铺本体阻挡（柱廊条带留空）+ 门口石阶（与可见石阶同源，不再偏大）
    this.colliders.push({ cx, cz, hx: SHOP_HX, hz: SHOP_HZ });
    const stepZ = stepCollider.zOffset * (cx > 0 ? -1 : 1);
    this.colliders.push({ cx, cz: cz + stepZ, hx: stepCollider.hx, hz: stepCollider.hz });
  }

  /** 支巷后的院落：小吃摊（收集目标）藏在支巷深处。 */
  private buildBackCourtyards(): void {
    const stalls = [
      { x: -13.5, z: 8, label: '马打滚摊' },
      { x: 13.5, z: -20, label: '牛肉条摊' },
    ];
    const geo = snackStallGeo();
    this.registerGeo(geo);
    this.snackStallSharedGeo = geo;
    // 共用同一份合并几何与顶点色材质（meshFromMerged 的 material 为全局缓存，不随场景释放）
    const stallMat = meshFromMerged(geo).material as THREE.MeshLambertMaterial;
    stallMat.vertexColors = true;
    for (const s of stalls) {
      const mesh = new THREE.Mesh(geo, stallMat);
      mesh.position.set(s.x, 0, s.z);
      this.scene.add(mesh);
      // 蒸笼冒热气的小圆柱装饰：底面贴合蒸笼顶（y=1.35+0.55/2=1.625）
      const steam = cylMesh(0.18, 0.5, 0xe8e4da);
      steam.position.set(s.x + 0.7, 1.625 + 0.25, s.z + 0.2);
      this.scene.add(steam);
    }
    // 围出院落的矮墙（阻挡走出支巷尽头）
    this.colliders.push({ cx: 14.2, cz: 8, hx: 0.5, hz: 7 });
    this.colliders.push({ cx: -14.2, cz: -20, hx: 0.5, hz: 7 });
    this.colliders.push({ cx: 14.2, cz: -20, hx: 0.5, hz: 7 });
    this.colliders.push({ cx: -14.2, cz: 8, hx: 0.5, hz: 7 });
  }

  /** 古码头 + 河岸。 */
  private buildWharf(): void {
    const dock = planeMesh(9, 4, C.dock);
    dock.position.set(0, 0.06, 42.5);
    this.scene.add(dock);
    // 码头木桩
    for (const [px, pz] of [[-3.5, 45.5], [3.5, 45.5]]) {
      const pile = cylMesh(0.22, 2.2, C.woodDark);
      pile.position.set(px, 1.1, pz);
      this.scene.add(pile);
    }
    // 龙江水面（独立几何体供顶点起伏动画；流动纹理）
    this.waterGeo = new THREE.PlaneGeometry(60, 60, 12, 12);
    this.registerGeo(this.waterGeo);
    const river = new THREE.Mesh(this.waterGeo, waterMaterial(C.river));
    river.rotation.x = -Math.PI / 2;
    river.position.set(0, 0.02, 78);
    this.scene.add(river);
    // 河岸阻挡（防止下水）
    this.colliders.push({ cx: 0, cz: 44.8, hx: 7, hz: 0.7 });
  }

  /** 彩调小舞台。 */
  private buildStage(): void {
    const platform = boxMesh(9, 0.5, 6, C.wood);
    platform.position.set(0, 0.25, -43);
    this.scene.add(platform);
    // 台基阻挡：玩家停在台口外，交互点在台前 (0, -40)（台前沿有效边界 -39.55，半径 3.0 可达）
    this.colliders.push({ cx: 0, cz: -43, hx: 4.5, hz: 3 });
    const backdrop = buildMergedBoxGeometry([
      { x: 0, y: 2.6, z: 0, sx: 9.5, sy: 4.4, sz: 0.4, color: C.stageBackdrop },
      { x: 0, y: 5.1, z: 0, sx: 10.4, sy: 0.5, sz: 1.2, color: C.roof },
      { x: -1.2, y: 3.4, z: 0.25, sx: 3.4, sy: 1.8, sz: 0.1, color: C.lantern },
      { x: 1.2, y: 3.4, z: 0.25, sx: 3.4, sy: 1.8, sz: 0.1, color: C.lantern },
    ]);
    this.registerGeo(backdrop);
    const bm = meshFromMerged(backdrop);
    bm.position.set(0, 0.5, -47.5);
    this.scene.add(bm);
    // 锣鼓架
    const gong = torusMesh(0.55, C.sign);
    gong.rotation.x = Math.PI / 2;
    gong.position.set(-3, 1.1, -43);
    this.scene.add(gong);
    const drum = cylMesh(0.4, 0.7, C.woodDark);
    drum.position.set(3, 0.85, -43);
    this.scene.add(drum);
    // 台前阻挡（走入幕布）
    this.colliders.push({ cx: 0, cz: -45.6, hx: 4.5, hz: 0.6 });
  }

  private buildNPCs(): void {
    const geos = [
      buildHumanoidGeo(C.npcA, 0x5a4a3a, 0x2a221a, 0xe8c8a8, { headscarf: 0xe8e0d0, vest: 0x8a5a34, apron: 0xd8c8a8, hairStyle: 'bun', frame: 'stout', prop: 'basket' }), // 豆腐圆婆婆：头巾 + 坎肩 + 围裙 + 发髻 + 豆腐圆子篓
      buildHumanoidGeo(C.npcB, 0x8a8a8a, 0x4a3a2a, 0xd8b898, { sash: 0x6a4527, apron: 0xd8c8a8, hairStyle: 'crop', prop: 'pipe' }), // 茶摊伙计：腰带 + 围裙 + 烟杆
    ];
    const spots: Array<[number, number, number]> = [
      [2.5, 39, 0.6], [-3.5, 12, -0.4],
    ];
    geos.forEach((geo, i) => {
      this.addNpc(geo, spots[i][0], spots[i][1], spots[i][2]);
      if (i === 0) {
        // 婆婆的豆腐圆摊（码头边）：复用支巷摊位几何与顶点色材质（均已登记/缓存，不泄漏）
        const stall = new THREE.Mesh(this.snackStallSharedGeo!, meshFromMerged(this.snackStallSharedGeo!).material);
        (stall.material as THREE.MeshLambertMaterial).vertexColors = true;
        stall.position.set(5.5, 0, 40.5);
        this.scene.add(stall);
      }
    });
  }

  /** 庭院与街边草簇（低画质密度减半，P2-5）。 */
  private buildGrass(): void {
    this.registerQualityDensity(buildGrassTufts(this.scene, 60, [-14, 14], [6, 14], 17));
    this.registerQualityDensity(buildGrassTufts(this.scene, 60, [-14, 14], [-26, -14], 19));
    this.registerQualityDensity(buildGrassTufts(this.scene, 50, [-22, -6], [16, 46], 29));
  }

  /** 街角与码头边行道树（实例化合并为 2 个 Draw Call）。 */
  private buildTrees(): void {
    const spots: Array<[number, number]> = [
      [-7.5, -6], [7.5, -10], [-8, 30], [8, 34],
    ];
    const { trunks, canopies } = buildPineTreeInstances(
      this.scene,
      spots.map(([x, z], i) => ({ x, z, rotY: i * 0.9, color: i % 2 ? P.greenDark : P.green })),
    );
    this.registerInstanced(trunks);
    this.registerInstanced(canopies);
  }

  /** 远景：山影 + 两侧绿意。 */
  private buildDistantViews(): void {
    const hills: BoxPart[] = [];
    for (let i = 0; i < 9; i++) {
      hills.push({
        x: -80 + i * 20, y: 5 + (i % 3) * 2.5, z: -90,
        sx: 18, sy: 9 + (i % 3) * 4, sz: 8, color: i % 2 ? 0x7d9a8c : 0x8aa896,
      });
    }
    const hg = buildMergedBoxGeometry(hills);
    this.registerGeo(hg);
    this.scene.add(meshFromMerged(hg));
  }

  private registerInteractions(): void {
    const defs: InteractDef[] = [
      { id: 'npc-p_attrice', label: '豆腐圆婆婆', x: 2.5, z: 39, radius: 2.6, kind: 'npc' },
      { id: 'food-niuroutiao', label: '牛肉条摊', x: 13.5, z: -20, radius: 2.8, kind: 'collect' },
      { id: 'food-madagun', label: '马打滚摊', x: -13.5, z: 8, radius: 2.8, kind: 'collect' },
      { id: 'food-doufangyuan', label: '豆腐圆摊', x: 5.5, z: 40.5, radius: 2.8, kind: 'collect' },
      // 5 家可交互商铺（打卡）——坐标必须在门面/柱廊侧（x=±4.8）：
      // 商铺碰撞体为 cx=±9.5, hx=4.3（x 占 5.2..13.8），玩家最多走到 ±4.75，
      // 若打卡点仍写在铺心 ±9.5，距离 5.0 > 交互半径 2.6，永远触发不了。
      { id: 'shop-tcm', label: CHECKIN_LABELS['shop-tcm'], x: -SHOP_FRONT_X, z: -27, radius: 2.6, kind: 'checkin' },
      { id: 'shop-bank', label: CHECKIN_LABELS['shop-bank'], x: SHOP_FRONT_X, z: -5, radius: 2.6, kind: 'checkin' },
      { id: 'shop-tea', label: CHECKIN_LABELS['shop-tea'], x: -SHOP_FRONT_X, z: 29, radius: 2.6, kind: 'checkin' },
      { id: 'shop-cloth', label: CHECKIN_LABELS['shop-cloth'], x: SHOP_FRONT_X, z: 21, radius: 2.6, kind: 'checkin' },
      { id: 'shop-grain', label: CHECKIN_LABELS['shop-grain'], x: SHOP_FRONT_X, z: -27, radius: 2.6, kind: 'checkin' },
      { id: 'stage', label: '彩调小舞台', x: 0, z: -40, radius: 3.0, kind: 'perform' },
      { id: 'wharf', label: `${CHECKIN_LABELS.wharf}打卡`, x: 0, z: 42.5, radius: 2.6, kind: 'checkin' },
    ];
    for (const d of defs) this.interactions.register(d);
    for (const c of this.colliders) this.player.addCollider(c);
  }
}