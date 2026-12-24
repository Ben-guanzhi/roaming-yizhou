/**
 * 场景：龙胜梯田（WP3）。
 * 层层梯田 + 吊脚楼寨子 + 彩调舞台，受宜州周边山寨意象启发的游戏化创作，
 * 非精确测绘复刻，全部文化文本标注待文化顾问审核。
 * 任务「梯田四季行」：梯田阿姐 → 圩市接球 → 怀远看戏 → 四牌楼打卡（跨场景）。
 *
 * 布局约定：玩家可行走区为 |x| ≤ 26 / |z| ≤ 22 的平坦谷地（y = 0），
 * 梯田是谷地之外逐级抬升的环形台地，只作景观，不参与碰撞（不埋交互点、
 * 不挡视线）。所有交互点、NPC、建筑碰撞体都在谷地内且与可见几何对齐。
 *
 * 构建规范（WP3 操作手册）：
 * - 所有 geometry/material/texture 经 registerGeo/registerInstanced/registerOwnedMat 登记；
 * - 散布禁用 Math.random()，必须种子化（参照 buildGrassTufts / buildPineTreeInstances 的 LCG）；
 * - 碰撞体在 registerInteractions 批量 this.player.addCollider；
 * - dispose 仅调用 this.disposeCore()，不额外释放共享基元与缓存材质。
 */
import {
  buildMergedBoxGeometry, meshFromMerged, planeMesh,
  buildGrassTufts, buildPineTreeInstances, type BoxPart,
} from '../core/assets';
import { buildHumanoidGeo } from '../core/humanoid';
import { P, GROUND_COOL, FOG_COOL, SKY_TOP_COOL, SKY_MID_COOL } from '../core/palette';
import { SceneBase, type SceneEnv } from '../core/sceneBase';
import type { SceneContext } from '../core/sceneManager';
import { makeInteractStrategy, stageDialogId } from '../interactions/strategies';
import { CHECKIN_LABELS } from '../data/scenes';
import type { InteractDef } from '../core/types';

/** 调色板（梯田凉绿调） */
const C = {
  ground: GROUND_COOL,
  terrace: 0x8aa896,
  terraceDark: 0x6a8a7c,
  terraceWater: 0x9ec4bc,
  wood: P.wood,
  woodDark: P.woodDark,
  roof: P.roof,
  roofDark: P.roofDark,
  deck: 0x9a8a6a,
  sign: P.sign,
  lantern: P.lantern,
  npcA: 0x4a8a7c,
  mountain: 0x7d9a8c,
};

/** 场景环境参数（山间清晨，凉绿雾）。 */
const ENV: SceneEnv = {
  fogNear: 35,
  fogFar: 130,
  fogColor: FOG_COOL,
  skyTop: SKY_TOP_COOL,
  skyMid: SKY_MID_COOL,
  hemi: { sky: 0xdcecf5, ground: 0x8a7a5a, intensity: 0.85 },
  sun: { color: 0xfff2d8, intensity: 0.8, pos: [20, 40, -10] },
  cloudCount: 6,
  cloudSeed: 21,
};

/** 谷地可走半宽（碰撞边界内沿）。 */
const WALK_HX = 26;
const WALK_HZ = 22;
/** 出生点：寨门内侧，正对梯田阿姐。 */
const SPAWN = { x: 0, z: 12 };

export class LongjiScene extends SceneBase {
  readonly sceneKey = 'longji';
  readonly title = '龙胜梯田';

  create(ctx: SceneContext): void {
    this.init(ctx);
    this.interactions.bindStrategy(makeInteractStrategy(stageDialogId(this.sceneKey)));
    this.buildLighting(ENV);
    this.buildGround();
    this.buildTerraces();
    this.buildVillage();
    this.buildStage();
    this.buildCheckinDeck();
    this.buildNpc();
    this.buildTrees();
    this.buildGrass();
    this.buildDistantViews();
    this.registerInteractions();
    ctx.player.teleport(SPAWN.x, SPAWN.z);
    ctx.player.setWorldBoundaryColliders({ minX: -60, maxX: 60, minZ: -60, maxZ: 60 });
  }

  update(_dt: number): void {
    this.animateShared(performance.now() / 1000);
  }

  dispose(_ctx: SceneContext): void {
    this.disposeCore();
  }

  private buildGround(): void {
    const ground = planeMesh(170, 170, C.ground);
    ground.position.y = -0.02;
    this.scene.add(ground);
  }

  /**
   * 梯田阶梯：谷地之外由内向外逐级抬升的环形台地（中心留空，不形成天花板），
   * 合并为单一几何体（一次 Draw Call）。
   */
  private buildTerraces(): void {
    const parts: BoxPart[] = [];
    const layers = 8;
    const band = 6;
    let ix = WALK_HX;
    let iz = WALK_HZ;
    for (let i = 0; i < layers; i++) {
      const ox = ix + band;
      const oz = iz + band;
      const h = 0.45;
      const y = (i + 1) * h - h / 2;
      // 奇数层用浅色（水映天光），偶数层深色（田埂）
      const color = i % 3 === 1 ? C.terraceWater : (i % 2 === 0 ? C.terrace : C.terraceDark);
      // 北 / 南（沿 x 铺满），东 / 西（沿 z 铺满）；四条盒在转角处重叠，视觉无缝
      parts.push({ x: 0, y, z: -(iz + oz) / 2, sx: ox * 2, sy: h, sz: oz - iz, color });
      parts.push({ x: 0, y, z: (iz + oz) / 2, sx: ox * 2, sy: h, sz: oz - iz, color });
      parts.push({ x: (ix + ox) / 2, y, z: 0, sx: ox - ix, sy: h, sz: iz * 2, color });
      parts.push({ x: -(ix + ox) / 2, y, z: 0, sx: ox - ix, sy: h, sz: iz * 2, color });
      ix = ox;
      iz = oz;
    }
    const geo = buildMergedBoxGeometry(parts);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
    // 谷地边界（玩家走不出寨子；梯田只作景观）
    this.colliders.push({ cx: 0, cz: WALK_HZ + 1, hx: WALK_HX + 2, hz: 1 });
    this.colliders.push({ cx: 0, cz: -(WALK_HZ + 1), hx: WALK_HX + 2, hz: 1 });
    this.colliders.push({ cx: WALK_HX + 1, cz: 0, hx: 1, hz: WALK_HZ + 2 });
    this.colliders.push({ cx: -(WALK_HX + 1), cz: 0, hx: 1, hz: WALK_HZ + 2 });
  }

  /** 吊脚楼寨子 + 寨门：合并为单一几何体（一次 Draw Call）。 */
  private buildVillage(): void {
    const parts: BoxPart[] = [];
    const spots: Array<[number, number]> = [
      [-12, 8], [12, 8], [-12, -4], [12, -4],
    ];
    for (const [x, z] of spots) {
      // 主体与屋顶
      parts.push({ x, y: 1.6, z, sx: 4, sy: 2.4, sz: 3.2, color: C.wood });
      parts.push({ x, y: 4.2, z, sx: 4.6, sy: 0.3, sz: 3.8, color: C.roofDark });
      // 四根吊脚柱（并入合并几何，不增 Draw Call）
      for (const [ox, oz] of [[-1.4, -1.2], [1.4, -1.2], [-1.4, 1.2], [1.4, 1.2]]) {
        parts.push({ x: x + ox, y: 0.4, z: z + oz, sx: 0.14, sy: 1.2, sz: 0.14, color: C.woodDark });
      }
      // 脊檩与门楣
      parts.push({ x, y: 4.55, z, sx: 3.2, sy: 0.18, sz: 0.2, color: C.roof });
      parts.push({ x, y: 1.1, z: z + 1.62, sx: 1.1, sy: 1.9, sz: 0.1, color: C.woodDark });
    }
    // 寨门：立在谷地南口（正对出生点），非交互物，仅作地标
    const gx = 0;
    const gz = 19;
    parts.push({ x: gx - 2.2, y: 1.5, z: gz, sx: 0.3, sy: 3, sz: 0.3, color: C.woodDark });
    parts.push({ x: gx + 2.2, y: 1.5, z: gz, sx: 0.3, sy: 3, sz: 0.3, color: C.woodDark });
    parts.push({ x: gx, y: 3.05, z: gz, sx: 4.9, sy: 0.35, sz: 0.35, color: C.woodDark });
    parts.push({ x: gx, y: 3.45, z: gz, sx: 3.4, sy: 0.45, sz: 0.2, color: C.sign });

    const geo = buildMergedBoxGeometry(parts);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
    // 寨子阻挡：与可见主体（4 × 3.2）严格对齐
    for (const [x, z] of spots) this.colliders.push({ cx: x, cz: z, hx: 2.3, hz: 1.9 });
  }

  /** 寨头彩调舞台：台基 + 四柱 + 顶棚 + 两盏灯笼，合并为单一几何体。 */
  private buildStage(): void {
    const sx = -16;
    const sz = 14;
    const parts: BoxPart[] = [
      // 台基
      { x: sx, y: 0.2, z: sz, sx: 5, sy: 0.4, sz: 3, color: C.deck },
      // 四柱
      { x: sx - 2.2, y: 1.9, z: sz - 1.2, sx: 0.18, sy: 3.4, sz: 0.18, color: C.woodDark },
      { x: sx + 2.2, y: 1.9, z: sz - 1.2, sx: 0.18, sy: 3.4, sz: 0.18, color: C.woodDark },
      { x: sx - 2.2, y: 1.9, z: sz + 1.2, sx: 0.18, sy: 3.4, sz: 0.18, color: C.woodDark },
      { x: sx + 2.2, y: 1.9, z: sz + 1.2, sx: 0.18, sy: 3.4, sz: 0.18, color: C.woodDark },
      // 顶棚与脊
      { x: sx, y: 3.75, z: sz, sx: 5.4, sy: 0.3, sz: 3.4, color: C.roofDark },
      { x: sx, y: 4.05, z: sz, sx: 3.6, sy: 0.25, sz: 0.24, color: C.roof },
      // 台口匾额
      { x: sx, y: 3.2, z: sz - 1.3, sx: 2.4, sy: 0.5, sz: 0.12, color: C.sign },
      // 灯笼（挂在前柱）
      { x: sx - 1.6, y: 2.7, z: sz - 1.25, sx: 0.32, sy: 0.42, sz: 0.32, color: C.lantern },
      { x: sx + 1.6, y: 2.7, z: sz - 1.25, sx: 0.32, sy: 0.42, sz: 0.32, color: C.lantern },
    ];
    const geo = buildMergedBoxGeometry(parts);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
    // 台基阻挡：玩家停在台口外，交互点在台前 (-16, 12)
    this.colliders.push({ cx: sx, cz: sz, hx: 2.5, hz: 1.5 });
  }

  /** 梯田观景台：木台 + 三面矮栏，打卡点在此（低矮不设碰撞，避免把交互点围死）。 */
  private buildCheckinDeck(): void {
    const dx = 18;
    const dz = -16;
    const parts: BoxPart[] = [
      { x: dx, y: 0.12, z: dz, sx: 4.4, sy: 0.24, sz: 4.4, color: C.deck },
    ];
    const rail = C.woodDark;
    parts.push({ x: dx, y: 0.6, z: dz - 2.2, sx: 4.4, sy: 0.16, sz: 0.16, color: rail });
    parts.push({ x: dx + 2.2, y: 0.6, z: dz, sx: 0.16, sy: 0.16, sz: 4.4, color: rail });
    parts.push({ x: dx, y: 0.6, z: dz + 2.2, sx: 4.4, sy: 0.16, sz: 0.16, color: rail });
    parts.push({ x: dx + 2.2, y: 1.05, z: dz - 2.2, sx: 0.14, sy: 1.1, sz: 0.14, color: rail });
    parts.push({ x: dx + 2.2, y: 1.05, z: dz + 2.2, sx: 0.14, sy: 1.1, sz: 0.14, color: rail });
    const geo = buildMergedBoxGeometry(parts);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
  }

  /** 梯田阿姐：低模人形（头巾 + 围裙 + 提篮），面向寨门方向。 */
  private buildNpc(): void {
    const geo = buildHumanoidGeo(0xa83c2c, 0x4a3a2a, 0x2a1a10, 0xe8c8a8, {
      headscarf: 0xd05a3a, sash: 0x6a4527, apron: 0xc9b48a,
      hairStyle: 'bun', frame: 'normal', prop: 'basket',
    });
    this.addNpc(geo, 0, 0, 0);
  }

  /**
   * 松树群：实例化合并为 2 个 InstancedMesh（树干 + 三层锥冠）。
   * 全部立在谷地内的四个角（台地外的树会被梯田台面埋住），立地即给圆形碰撞。
   */
  private buildTrees(): void {
    const spots: Array<[number, number]> = [
      [-22, 17], [22, 17], [-22, -18], [22, -18],
    ];
    const { trunks, canopies } = buildPineTreeInstances(
      this.scene,
      spots.map(([x, z], i) => ({ x, z, rotY: i * 0.8, color: i % 2 ? P.greenDark : P.green })),
    );
    this.registerInstanced(trunks);
    this.registerInstanced(canopies);
    for (const [x, z] of spots) this.colliders.push({ cx: x, cz: z, r: 0.7 });
  }

  /** 草簇：InstancedMesh，种子化撒点，低画质密度减半（只撒谷地内，避免插进梯田台地）。 */
  private buildGrass(): void {
    this.registerQualityDensity(buildGrassTufts(this.scene, 60, [-24, 24], [-20, 20], 7));
    this.registerQualityDensity(buildGrassTufts(this.scene, 30, [-24, -14], [-20, -8], 19));
  }

  /** 远山色块：合并几何体，置于雾界内（fogFar 130）保证可见轮廓。 */
  private buildDistantViews(): void {
    const parts: BoxPart[] = [];
    for (let i = 0; i < 6; i++) {
      const w = 30 - i * 3;
      parts.push({
        x: -50 + i * 14, y: 8 + (i % 2) * 4, z: -88,
        sx: w, sy: 12 + (i % 3) * 4, sz: 8,
        color: i % 2 ? C.terraceDark : C.mountain,
      });
    }
    const mg = buildMergedBoxGeometry(parts);
    this.registerGeo(mg);
    this.scene.add(meshFromMerged(mg));
  }

  private registerInteractions(): void {
    const defs: InteractDef[] = [
      { id: 'npc-terraces', label: '和梯田阿姐搭话', kind: 'npc', x: 0, z: 0, radius: 2.6 },
      { id: 'checkin-terrace', label: `${CHECKIN_LABELS['checkin-terrace']}打卡`, kind: 'checkin', x: 18, z: -16, radius: 2.8 },
      { id: 'stage', label: '寨头彩调舞台', kind: 'perform', x: -16, z: 12, radius: 2.8 },
    ];
    for (const d of defs) this.interactions.register(d);
    for (const c of this.colliders) this.player.addCollider(c);
  }
}
