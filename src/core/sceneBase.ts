/**
 * 场景基类：五个场景共用的骨架（资源登记、碰撞收集、交互注册、
 * 公共 update 动画、dispose 模板）与画质缩放钩子。
 *
 * 资源策略（P2-1）：登记即释放。场景构建期产生的一切资源经
 * `registerGeo` / `registerInstanced` / `registerOwnedMat` 登记，
 * dispose 时按基类模板统一释放。核心基元几何体（GEO.*）与全局
 * 缓存材质（sharedMaterial / humanoidMaterial）跨场景共享、永不
 * dispose；场景独占的附加材质（如天空穹顶）须 registerOwnedMat。
 */
import * as THREE from 'three';
import { buildSkyDome, buildCloudGroup } from './assets';
import type { Collider } from './types';
import type { SceneContext, SceneModule } from './sceneManager';
import type { Player } from '../player/player';
import { InteractionRegistry } from '../interactions/registry';
import { humanoidMaterial } from './humanoid';

export interface SceneEnv {
  fogNear: number;
  fogFar: number;
  /** 雾色（与天空地平线同色，远景融入天际） */
  fogColor: number;
  skyTop: number;
  skyMid: number;
  hemi: { sky: number; ground: number; intensity: number };
  sun: { color: number; intensity: number; pos: [number, number, number] };
  /** 云团数量；0 = 无云 */
  cloudCount: number;
  /** 云漂移种子 */
  cloudSeed: number;
}

export interface SceneLook {
  /** 场景英文 id（与 QUESTS / 菜单 / 场景步骤 scene 字段同源） */
  sceneKey: string;
  /** 中文标题（加载文案等展示用） */
  title: string;
}

export abstract class SceneBase implements SceneModule {
  readonly scene = new THREE.Scene();
  readonly interactions = new InteractionRegistry();
  protected colliders: Collider[] = [];
  protected player!: Player;
  protected quality: 'low' | 'high' = 'high';
  private geos: THREE.BufferGeometry[] = [];
  private instanced: THREE.InstancedMesh[] = [];
  private qualityScaled: Array<{ im: THREE.InstancedMesh; full: number }> = [];
  private ownedMats: THREE.Material[] = [];
  private npcGroups: THREE.Object3D[] = [];
  private cloudGroup: THREE.Group | null = null;
  private cloudDrift = 8;
  protected look!: SceneLook;

  /** 稳定英文 id（QUESTS / 音频 profile / 存档键引用） */
  abstract get sceneKey(): string;
  /** 中文标题（加载文案展示用） */
  abstract get title(): string;

  /**
   * 低画质缩放（P2-5）：默认全量；子类重写以削减密度
   * （草簇 / 峰林 / 云团数量等）。在 create 开头通过
   * `applyQuality(quality)` 生效。
   */
  protected scaleFor(q: 'low' | 'high'): number {
    return q === 'low' ? 0.5 : 1;
  }

  /** 子类在 create 开头调用：记录玩家与画质。 */
  protected init(ctx: SceneContext): void {
    this.player = ctx.player;
    this.quality = ctx.quality;
    this.player.clearColliders();
    this.player.clearWorldBounds?.();
    this.colliders.length = 0;
  }

  /**
   * 公共灯光 + 雾 + 天空穹顶 + 云层（P2-1）：四场景共用的环境骨架。
   * 场景差异全部经 SceneEnv 参数化；云团数为 0 时不建云。
   */
  protected buildLighting(env: SceneEnv): void {
    this.scene.add(new THREE.HemisphereLight(env.hemi.sky, env.hemi.ground, env.hemi.intensity));
    const sun = new THREE.DirectionalLight(env.sun.color, env.sun.intensity);
    sun.position.set(env.sun.pos[0], env.sun.pos[1], env.sun.pos[2]);
    this.scene.add(sun);
    this.scene.fog = new THREE.Fog(env.fogColor, env.fogNear, env.fogFar);
    this.addSky(env.skyTop, env.fogColor, env.skyMid);
    if (env.cloudCount > 0) this.addClouds(env.cloudSeed, env.cloudCount);
  }

  /** 创建天空穹顶（登记几何与独占材质，dispose 统一释放）。 */
  protected addSky(top: number, horizon: number, mid: number): void {
    const sky = buildSkyDome(top, horizon, mid);
    this.geos.push(sky.geometry);
    this.ownedMats.push(sky.material as THREE.Material);
    this.scene.add(sky);
  }

  /** 创建公共低模云层（登记几何；drift 为水平漂移幅度）。 */
  protected addClouds(seed: number, count: number, drift = 8): void {
    if (count <= 0) return;
    const clouds = buildCloudGroup(seed, count);
    this.geos.push(clouds.geo);
    this.cloudGroup = clouds.group;
    this.cloudDrift = drift;
    this.scene.add(this.cloudGroup);
  }

  /** NPC 待机呼吸摆动（错相位，避免同步机械感）。 */
  protected addNpcBreathe(g: THREE.Object3D): void {
    this.npcGroups.push(g);
    this.scene.add(g);
  }

  /**
   * 放置一个 NPC：登记人形几何（场景独占，dispose 释放）、挂载并加入
   * 呼吸摆动组。返回 Group 供场景追加附属物（茶摊等）。
   */
  protected addNpc(geo: THREE.BufferGeometry, x: number, z: number, rotY: number): THREE.Group {
    this.registerGeo(geo);
    const g = new THREE.Group();
    g.add(new THREE.Mesh(geo, humanoidMaterial()));
    g.position.set(x, 0, z);
    g.rotation.y = rotY;
    this.addNpcBreathe(g);
    return g;
  }

  protected registerGeo(g: THREE.BufferGeometry): void {
    this.geos.push(g);
  }

  /** InstancedMesh 已自行加入场景；仅登记以统一释放。 */
  protected registerInstanced(im: THREE.InstancedMesh): void {
    this.instanced.push(im);
  }

  /**
   * 登记受画质密度影响的实例网格:按满密度构建并记录原始数量,
   * 绘制数量随画质缩放(局内切换画质可即时生效并恢复)。
   */
  protected registerQualityDensity(im: THREE.InstancedMesh): void {
    this.qualityScaled.push({ im, full: im.count });
    this.registerInstanced(im);
    this.applyDensity(this.quality);
  }

  private applyDensity(q: 'low' | 'high'): void {
    const k = this.scaleFor(q);
    for (const { im, full } of this.qualityScaled) im.count = Math.max(1, Math.round(full * k));
  }

  /** 局内切换画质:更新密度;水面顶点动画等读取 this.quality 的逻辑随之生效。 */
  setQuality(q: 'low' | 'high'): void {
    this.quality = q;
    this.applyDensity(q);
  }

  /** 场景独占的附加材质（共享缓存材质无需登记）。 */
  protected registerOwnedMat(m: THREE.Material): void {
    this.ownedMats.push(m);
  }

  protected addBoxCollider(cx: number, cz: number, hx: number, hz: number): void {
    this.colliders.push({ cx, cz, hx, hz });
  }

  protected addCircleCollider(cx: number, cz: number, r: number): void {
    this.colliders.push({ cx, cz, r });
  }

  /** 公共 update：云漂移 + NPC 呼吸。子类追加自有动画后调用。 */
  protected animateShared(t: number): void {
    if (this.cloudGroup) this.cloudGroup.position.x = Math.sin(t * 0.02) * this.cloudDrift;
    this.npcGroups.forEach((g, i) => {
      g.position.y = Math.sin(t * 1.6 + i * 2.1) * 0.03;
    });
  }

  /** 基类清理模板：登记资源释放 → 清场景 → 清玩家碰撞与交互表。 */
  protected disposeCore(): void {
    for (const g of this.geos) g.dispose();
    this.geos.length = 0;
    for (const im of this.instanced) {
      this.scene.remove(im);
      im.dispose();
    }
    this.instanced.length = 0;
    this.qualityScaled.length = 0;
    for (const m of this.ownedMats) m.dispose();
    this.ownedMats.length = 0;
this.colliders.length = 0;
this.npcGroups.length = 0;
    this.cloudGroup = null;
    this.interactions.clear();
while (this.scene.children.length > 0) {
this.scene.remove(this.scene.children[0]);
}
this.player.clearColliders();
    this.scene.fog = null;
  }

  abstract create(ctx: SceneContext): void;
  abstract update(dt: number): void;
  abstract dispose(ctx: SceneContext): void;
}