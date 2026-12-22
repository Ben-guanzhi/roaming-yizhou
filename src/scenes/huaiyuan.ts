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
  planeMesh, torusMesh, GEO, waterMaterial, tickWaterFlow,
  pineTree, buildGrassTufts, buildSkyDome, buildCloudGroup, type BoxPart,
} from '../core/assets';
import { P, GROUND_WARM, FOG_SKY, SKY_TOP_WARM, SKY_MID_WARM } from '../core/palette';
import { buildHumanoidGeo, humanoidMaterial } from '../core/humanoid';
import type { SceneModule, SceneContext } from '../core/sceneManager';
import type { Player } from '../player/player';
import { InteractionRegistry } from '../interactions/registry';
import type { InteractDef, Collider } from '../core/types';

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

/** 商铺体块 + 坡屋顶 + 骑楼雨棚，一次合并。 */
function shopGeoParts(w: number, d: number, brick: number): { body: BoxPart[]; roof: BoxPart[] } {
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
  return { body, roof };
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

export class HuaiyuanScene implements SceneModule {
  readonly id = '怀远古镇';
  readonly scene = new THREE.Scene();
  readonly interactions = new InteractionRegistry();
  private colliders: Collider[] = [];
  private builtGeos: THREE.BufferGeometry[] = [];
  private npcGroups: THREE.Group[] = [];
  private cloudGroup = new THREE.Group();
  private waterGeo: THREE.BufferGeometry | null = null;
  /** 小吃摊共用几何（支巷两摊 + 婆婆摊，构建期一次生成，dispose 统一释放）。 */
  private snackStallSharedGeo: THREE.BufferGeometry | null = null;
  private instanced: THREE.InstancedMesh[] = [];
  private player!: Player;

  create(ctx: SceneContext): void {
    this.player = ctx.player;
    this.player.clearColliders();
    this.colliders.length = 0;
    this.builtGeos.length = 0;
    this.instanced.length = 0;

    this.buildLighting();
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
  }

  update(_dt: number): void {
    const t = performance.now() / 1000;
    // 云缓慢漂移
    this.cloudGroup.position.x = Math.sin(t * 0.02) * 8;
    // 水面纹理流动（全局推进）
    tickWaterFlow(_dt);
    // NPC 待机呼吸（错相位）
    this.npcGroups.forEach((g, i) => {
      g.position.y = Math.sin(t * 1.6 + i * 2.1) * 0.03;
    });
    // 河面起伏（远处龙江意象）
    if (this.waterGeo) {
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

  private buildLighting(): void {
    this.scene.add(new THREE.HemisphereLight(0xdcecf5, 0x8a7a5a, 0.85));
    const sun = new THREE.DirectionalLight(0xfff2d8, 0.8);
    sun.position.set(20, 40, -10);
    this.scene.add(sun);
    this.scene.fog = new THREE.Fog(FOG_SKY, 45, 140);
    // 天空穹顶
    const sky = buildSkyDome(SKY_TOP_WARM, FOG_SKY, SKY_MID_WARM);
    this.builtGeos.push(sky.geometry);
    this.scene.add(sky);
    const clouds = buildCloudGroup(17);
    this.builtGeos.push(clouds.geo);
    this.cloudGroup = clouds.group;
    this.scene.add(this.cloudGroup);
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
    const cols = new THREE.InstancedMesh(GEO.cylGeo, this.materialFor(C.brick2), count);
    const m = new THREE.Matrix4();
    let idx = 0;
    for (const z of zList) {
      for (const x of [-4.3, 4.3]) {
        m.makeTranslation(x, 2.1, z);
        cols.setMatrixAt(idx++, m);
      }
    }
    this.scene.add(cols);
    this.instanced.push(cols);

    // 暖黄灯笼（InstancedMesh）
    const lanterns = new THREE.InstancedMesh(GEO.sphereGeo, this.materialFor(C.lantern), 12);
    idx = 0;
    for (const z of [-26, -10, 6, 22]) {
      for (const x of [-3.6, 3.6]) {
        m.makeTranslation(x, 3.6, z);
        lanterns.setMatrixAt(idx++, m);
      }
    }
    this.scene.add(lanterns);
    this.instanced.push(lanterns);
  }

  private materialFor(color: number): THREE.MeshLambertMaterial {
    // 复用 core 的按色缓存的材质
    const key = `huaiyuan-${color}`;
    let mat = this.scene.userData[key] as THREE.MeshLambertMaterial | undefined;
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ color, flatShading: true });
      this.scene.userData[key] = mat;
    }
    return mat;
  }

  private buildShop(cx: number, cz: number, brick: number): void {
    const { body, roof } = shopGeoParts(7.5, 9, brick);
    const bodyGeo = buildMergedBoxGeometry(body);
    const roofGeo = buildMergedBoxGeometry(roof);
    this.builtGeos.push(bodyGeo, roofGeo);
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
    // 商铺本体阻挡（柱廊条带留空）
    this.colliders.push({ cx, cz, hx: 4.3, hz: 4.8 });
  }

  /** 支巷后的院落：小吃摊（收集目标）藏在支巷深处。 */
  private buildBackCourtyards(): void {
    const stalls = [
      { x: -13.5, z: 8, label: '马打滚摊' },
      { x: 13.5, z: -20, label: '牛肉条摊' },
    ];
    const geo = snackStallGeo();
    this.builtGeos.push(geo);
    this.snackStallSharedGeo = geo;
    // 共用同一份合并几何与顶点色材质（meshFromMerged 的 material 为全局缓存，不随场景释放）
    const stallMat = meshFromMerged(geo).material as THREE.MeshLambertMaterial;
    stallMat.vertexColors = true;
    for (const s of stalls) {
      const mesh = new THREE.Mesh(geo, stallMat);
      mesh.position.set(s.x, 0, s.z);
      this.scene.add(mesh);
      // 蒸笼冒热气的小圆柱装饰
      const steam = cylMesh(0.18, 0.5, 0xe8e4da);
      steam.position.set(s.x + 0.6, 2.0, s.z);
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
    this.builtGeos.push(this.waterGeo);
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
    const backdrop = buildMergedBoxGeometry([
      { x: 0, y: 2.6, z: 0, sx: 9.5, sy: 4.4, sz: 0.4, color: C.stageBackdrop },
      { x: 0, y: 5.1, z: 0, sx: 10.4, sy: 0.5, sz: 1.2, color: C.roof },
      { x: -1.2, y: 3.4, z: 0.25, sx: 3.4, sy: 1.8, sz: 0.1, color: C.lantern },
      { x: 1.2, y: 3.4, z: 0.25, sx: 3.4, sy: 1.8, sz: 0.1, color: C.lantern },
    ]);
    this.builtGeos.push(backdrop);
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
      this.builtGeos.push(geo);
      const g = new THREE.Group();
      g.add(new THREE.Mesh(geo, humanoidMaterial()));
      g.position.set(spots[i][0], 0, spots[i][1]);
      g.rotation.y = spots[i][2];
      this.scene.add(g);
      this.npcGroups.push(g);
      if (i === 0) {
        // 婆婆的豆腐圆摊（码头边）：复用支巷摊位几何与顶点色材质（均已登记/缓存，不泄漏）
        const stall = new THREE.Mesh(this.snackStallSharedGeo!, meshFromMerged(this.snackStallSharedGeo!).material);
        (stall.material as THREE.MeshLambertMaterial).vertexColors = true;
        stall.position.set(5.5, 0, 40.5);
        this.scene.add(stall);
      }
    });
  }

  /** 庭院与街边草簇。 */
  private buildGrass(): void {
    this.instanced.push(
      buildGrassTufts(this.scene, 60, [-14, 14], [6, 14], 17),
      buildGrassTufts(this.scene, 60, [-14, 14], [-26, -14], 19),
      buildGrassTufts(this.scene, 50, [-22, -6], [16, 46], 29),
    );
  }

  /** 街角与码头边行道树。 */
  private buildTrees(): void {
    const spots: Array<[number, number]> = [
      [-7.5, -6], [7.5, -10], [-8, 30], [8, 34],
    ];
    spots.forEach(([x, z], i) => {
      const tree = pineTree(i % 2 ? P.greenDark : P.green);
      tree.position.set(x, 0, z);
      tree.rotation.y = i * 0.9;
      this.scene.add(tree);
    });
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
    this.builtGeos.push(hg);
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
      { id: 'shop-tcm', label: '回春药材铺', x: -4.8, z: -27, radius: 2.6, kind: 'checkin' },
      { id: 'shop-bank', label: '万丰钱庄', x: 4.8, z: -5, radius: 2.6, kind: 'checkin' },
      { id: 'shop-tea', label: '听雨茶楼', x: -4.8, z: 29, radius: 2.6, kind: 'checkin' },
      { id: 'shop-cloth', label: '锦昌布行', x: 4.8, z: 21, radius: 2.6, kind: 'checkin' },
      { id: 'shop-grain', label: '丰禾粮铺', x: 4.8, z: -27, radius: 2.6, kind: 'checkin' },
      { id: 'stage', label: '彩调小舞台', x: 0, z: -40, radius: 3.0, kind: 'perform' },
      { id: 'wharf', label: '古码头打卡', x: 0, z: 42.5, radius: 2.6, kind: 'checkin' },
    ];
    for (const d of defs) this.interactions.register(d);
    for (const c of this.colliders) this.player.addCollider(c);
  }
}