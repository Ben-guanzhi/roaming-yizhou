/**
 * 歌圩集市：环形市集 + 中心彩调小戏台（游戏创作场景，非官方地图）。
 * 与前三场景差异：布局为环形（360° 环视），玩法骨架为民俗小游戏
 * （folkgame 交互），氛围音色为节庆鼓锣 + 人群嗡鸣（见 audio.ts market profile）。
 * 文化内容（小游戏名/描述/台词）全部集中在 src/data，标注待文化顾问审核。
 */
import * as THREE from 'three';
import type { SceneContext } from '../core/sceneManager';
import {
  buildMergedBoxGeometry, meshFromMerged, GEO, sharedMaterial,
} from '../core/assets';
import { buildHumanoidGeo } from '../core/humanoid';
import { GROUND_WARM, FOG_SKY, SKY_TOP_WARM, SKY_MID_WARM } from '../core/palette';
import { SceneBase, type SceneEnv } from '../core/sceneBase';
import { makeInteractStrategy, stageDialogId } from '../interactions/strategies';
import { CHECKIN_LABELS } from '../data/scenes';

const C = {
  stall: 0xb8734a, stall2: 0xa85a3a, roof: 0x8a4a32, canopy: 0xd05a3a,
  stageWood: 0x8a5a3a, stageRoof: 0x9a3a2a, ground: GROUND_WARM,
  lantern: 0xe8a04a, flag: 0xd05a3a, stone: 0x9a9184,
};

/** 环形市集摊位参数（角度、半径固定，构建期一次成型）。 */
const RING_R = 13;
const STALL_COUNT = 10;

/** 场景环境参数（节庆暖光）。 */
const ENV: SceneEnv = {
  fogNear: 45,
  fogFar: 140,
  fogColor: FOG_SKY,
  skyTop: SKY_TOP_WARM,
  skyMid: SKY_MID_WARM,
  hemi: { sky: 0xfff4e0, ground: 0x9a8a70, intensity: 1.1 },
  sun: { color: 0xfff0d8, intensity: 0.75, pos: [20, 40, 12] },
  cloudCount: 6,
  cloudSeed: 23,
};

export class MarketScene extends SceneBase {
  readonly sceneKey = 'market';
  readonly title = '歌圩集市';

  create(ctx: SceneContext): void {
    this.init(ctx);
    this.interactions.bindStrategy(makeInteractStrategy(stageDialogId(this.sceneKey)));
    ctx.player.teleport(0, 6); // 南面牌坊内侧出生（相机在身后 z≈13.7，不会被牌坊横梁遮住）
    this.buildLighting(ENV);
    this.buildGround();
    this.buildGate();
    this.buildStalls();
    this.buildStage();
    this.buildGameProps();
    this.buildLanterns();
    this.buildNPCs();
    this.registerInteractions();
    ctx.player.setWorldBoundaryColliders({ minX: -30, maxX: 30, minZ: -30, maxZ: 30 });
  }

  update(_dt: number): void {
    this.animateShared(performance.now() / 1000);
  }

  dispose(_ctx: SceneContext): void {
    this.disposeCore();
  }

  private buildGround(): void {
    const groundGeo = buildMergedBoxGeometry([
      { x: 0, y: -0.02, z: 0, sx: 66, sy: 0.04, sz: 66, color: C.ground },
      // 中心戏台圜（石板地）
      { x: 0, y: 0.0, z: 0, sx: 17, sy: 0.06, sz: 17, color: C.stone },
    ]);
    this.registerGeo(groundGeo);
    this.scene.add(meshFromMerged(groundGeo));
  }

  /** 南面入口牌坊（环形市集的开口）。 */
  private buildGate(): void {
    const geo = buildMergedBoxGeometry([
      { x: -3, y: 2.2, z: RING_R + 3, sx: 0.8, sy: 4.4, sz: 0.8, color: C.stageWood },
      { x: 3, y: 2.2, z: RING_R + 3, sx: 0.8, sy: 4.4, sz: 0.8, color: C.stageWood },
      { x: 0, y: 4.8, z: RING_R + 3, sx: 7.2, sy: 0.5, sz: 1.0, color: C.stageRoof },
      { x: 0, y: 5.3, z: RING_R + 3, sx: 2.4, sy: 0.5, sz: 1.2, color: C.canopy },
    ]);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
    this.colliders.push(
      { cx: -3, cz: RING_R + 3, hx: 0.6, hz: 0.6 },
      { cx: 3, cz: RING_R + 3, hx: 0.6, hz: 0.6 },
    );
  }

  /** 环形摊位：全部摊位合并进一块几何（每色一次 Draw Call）。 */
  private buildStalls(): void {
    const parts: Array<{ x: number; y: number; z: number; sx: number; sy: number; sz: number; color: number }> = [];
    for (let i = 0; i < STALL_COUNT; i++) {
      // 南向开口（i=5 附近留空）让玩家从牌坊进入
      if (i === 5) continue;
      const a = (i / STALL_COUNT) * Math.PI * 2;
      const x = Math.cos(a) * RING_R;
      const z = Math.sin(a) * RING_R;
      const color = i % 3 === 0 ? C.stall2 : C.stall;
      parts.push({ x, y: 1.1, z, sx: 3.2, sy: 2.2, sz: 1.8, color });
      parts.push({ x, y: 2.35, z, sx: 3.6, sy: 0.4, sz: 2.2, color: C.roof });
      parts.push({ x, y: 2.75, z, sx: 3.4, sy: 0.3, sz: 2.0, color: C.canopy });
      this.colliders.push({ cx: x, cz: z, hx: 1.9, hz: 1.2 });
    }
    const geo = buildMergedBoxGeometry(parts);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
  }

  /** 中心彩调小戏台（圆形台基 + 攒尖顶，四根柱不打透视线）。 */
  private buildStage(): void {
    const geo = buildMergedBoxGeometry([
      { x: 0, y: 0.25, z: 0, sx: 7.6, sy: 0.5, sz: 7.6, color: C.stone },
      { x: 0, y: 1.2, z: 0, sx: 6.6, sy: 0.3, sz: 6.6, color: C.stageWood },
      { x: -3, y: 2.4, z: 0, sx: 0.5, sy: 2.4, sz: 0.5, color: C.stageRoof },
      { x: 3, y: 2.4, z: 0, sx: 0.5, sy: 2.4, sz: 0.5, color: C.stageRoof },
      { x: 0, y: 2.4, z: -3, sx: 0.5, sy: 2.4, sz: 0.5, color: C.stageRoof },
      { x: 0, y: 2.4, z: 3, sx: 0.5, sy: 2.4, sz: 0.5, color: C.stageRoof },
      { x: 0, y: 4.0, z: 0, sx: 4.6, sy: 0.5, sz: 4.6, color: C.stageRoof },
      { x: 0, y: 4.8, z: 0, sx: 1.6, sy: 1.0, sz: 1.6, color: C.canopy },
    ]);
    this.registerGeo(geo);
    this.scene.add(meshFromMerged(geo));
    this.colliders.push({ cx: 0, cz: 0, hx: 4.2, hz: 4.2 });
  }

  /** 小游戏设施：绣球架（西北）与扁担架（东北）。 */
  private buildGameProps(): void {
    const tossGeo = buildMergedBoxGeometry([
      { x: -9, y: 0.1, z: -9, sx: 2.6, sy: 0.2, sz: 2.6, color: 0x8a6438 },
      { x: -9, y: 1.6, z: -9, sx: 2.2, sy: 0.35, sz: 2.2, color: 0x9a7448 },
      { x: -10.1, y: 0.9, z: -9, sx: 0.22, sy: 1.8, sz: 0.22, color: 0x6a4a28 },
      { x: -7.9, y: 0.9, z: -9, sx: 0.22, sy: 1.8, sz: 0.22, color: 0x6a4a28 },
    ]);
    this.registerGeo(tossGeo);
    this.scene.add(meshFromMerged(tossGeo));
    this.colliders.push({ cx: -9, cz: -9, hx: 1.6, hz: 1.6 });

    const rhythmGeo = buildMergedBoxGeometry([
      { x: 9, y: 0.1, z: -9, sx: 2.8, sy: 0.25, sz: 1.8, color: 0x7a5a3a },
      { x: 9, y: 0.9, z: -9.8, sx: 2.4, sy: 0.3, sz: 0.3, color: 0x9a7448 },
      { x: 9, y: 0.9, z: -9.2, sx: 2.4, sy: 0.3, sz: 0.3, color: 0x9a7448 },
      { x: 9, y: 0.9, z: -8.6, sx: 2.4, sy: 0.3, sz: 0.3, color: 0x9a7448 },
      { x: 9, y: 0.9, z: -8.0, sx: 2.4, sy: 0.3, sz: 0.3, color: 0x9a7448 },
    ]);
    this.registerGeo(rhythmGeo);
    this.scene.add(meshFromMerged(rhythmGeo));
    this.colliders.push({ cx: 9, cz: -9, hx: 1.9, hz: 1.1 });

    // 织锦架（北侧居中）：木架 + 四色垂线（游戏创作文案，待文化顾问审核）
    const memoryGeo = buildMergedBoxGeometry([
      { x: 0, y: 0.1, z: -13, sx: 2.8, sy: 0.22, sz: 1.3, color: 0x7a5a3a },
      { x: -1.2, y: 1.4, z: -13, sx: 0.26, sy: 2.6, sz: 0.26, color: 0x6a4a28 },
      { x: 1.2, y: 1.4, z: -13, sx: 0.26, sy: 2.6, sz: 0.26, color: 0x6a4a28 },
      { x: 0, y: 2.66, z: -13, sx: 2.7, sy: 0.3, sz: 0.3, color: 0x8a6438 },
      { x: -0.9, y: 2.1, z: -13, sx: 0.1, sy: 1.0, sz: 0.1, color: 0xc94a3a },
      { x: -0.3, y: 2.1, z: -13, sx: 0.1, sy: 1.0, sz: 0.1, color: 0xd8a83a },
      { x: 0.3, y: 2.1, z: -13, sx: 0.1, sy: 1.0, sz: 0.1, color: 0x3a6a9a },
      { x: 0.9, y: 2.1, z: -13, sx: 0.1, sy: 1.0, sz: 0.1, color: 0x4a8a5a },
    ]);
    this.registerGeo(memoryGeo);
    this.scene.add(meshFromMerged(memoryGeo));
    this.colliders.push({ cx: 0, cz: -13, hx: 1.6, hz: 1.0 });
  }

  /** 环形灯笼（InstancedMesh，一个 Draw Call 挂满一圈）。 */
  private buildLanterns(): void {
    const count = 14;
    const lanterns = new THREE.InstancedMesh(
      GEO.boxGeo,
      sharedMaterial('market-lantern', C.lantern),
      count,
    );
    const m = new THREE.Matrix4();
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2;
      const x = Math.cos(a) * (RING_R + 1.2);
      const z = Math.sin(a) * (RING_R + 1.2);
      m.makeScale(0.5, 0.6, 0.5);
      m.setPosition(x, 4.2, z);
      lanterns.setMatrixAt(i, m);
    }
    this.scene.add(lanterns);
    this.registerQualityDensity(lanterns);
  }

  private buildNPCs(): void {
    const mk = (cx: number, cz: number, shirt: number, hair: number, skin: number, costume: Parameters<typeof buildHumanoidGeo>[4]) => {
      const geo = buildHumanoidGeo(shirt, 0x4a3a2a, hair, skin, costume);
      this.addNpc(geo, cx, cz, Math.atan2(-cx, -cz) || 0);
    };
    // 圩日阿姐：红头巾 + 腰带 + 围裙 + 发髻（游戏创作文本，待文化顾问审核）
    mk(-3.4, 6.5, 0xa83c2c, 0x2a1a10, 0xe8c8a8, {
      headscarf: 0xd05a3a, sash: 0x6a4527, apron: 0xc9b48a, hairStyle: 'bun', frame: 'normal', prop: 'basket',
    });
    // 卖货郎：蓝布衫 + 深色坎肩 + 挑担（横担过肩，两端挂箩，游戏创作文本）
    mk(8.5, 10, 0x3a5a7a, 0x2a1a10, 0xd8b898, {
      vest: 0x4a3a2a, hairStyle: 'crop', frame: 'slim', prop: 'pole',
    });
  }

  private registerInteractions(): void {
    // 碰撞体注册（与其余场景一致：构建期收集，注册期一次性交给玩家）
    for (const c of this.colliders) this.player.addCollider(c);
    this.interactions.register({
      id: 'npc-jiejie', label: '和圩日阿姐搭话', kind: 'npc',
      x: -3.4, z: 6.5, radius: 2.4,
    });
    this.interactions.register({
      id: 'npc-langgong', label: '逛逛卖货郎的挑子', kind: 'npc',
      x: 8.5, z: 10, radius: 2.4,
    });
    // 民俗小游戏：策略统一为 folkgame，数据带游戏类型
    this.interactions.register({
      id: 'game-toss', label: '上绣球架 · 接三球', kind: 'folkgame',
      x: -9, z: -11, radius: 3.0, data: { game: 'toss', questTarget: 'game-toss' },
    });
    this.interactions.register({
      id: 'game-rhythm', label: '上扁担架 · 敲四拍', kind: 'folkgame',
      x: 9, z: -11, radius: 3.0, data: { game: 'rhythm', questTarget: 'game-rhythm' },
    });
    this.interactions.register({
      id: 'game-memory', label: '上织锦架 · 记住纹样', kind: 'folkgame',
      x: 0, z: -15, radius: 3.0, data: { game: 'memory', questTarget: 'game-memory' },
    });
    this.interactions.register({
      id: 'checkin-gate', label: `在${CHECKIN_LABELS['checkin-gate']}下打卡`, kind: 'checkin',
      x: 0, z: RING_R + 3, radius: 3.0,
    });
  }
}