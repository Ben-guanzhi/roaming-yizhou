/**
 * 场景管理器：菜单 ↔ 场景切换、旧场景资源释放、加载界面。
 * 每个场景实现 SceneModule 生命周期：create / update / dispose。
 */

import * as THREE from 'three';
import type { Renderer } from './renderer';
import { QuestEngine } from '../interactions/quests';
import type { InteractionRegistry } from '../interactions/registry';
import { UIRegistry } from '../ui/registry';

export interface SceneModule {
  /** 稳定英文 id（QUESTS/音频 profile/存档键引用，永不改文案） */
  readonly sceneKey: string;
  /** 中文标题（仅加载文案展示） */
  readonly title: string;
  readonly scene: THREE.Scene;
  /** 交互注册表（场景可交互时提供；只读语义） */
  readonly interactions?: InteractionRegistry;
  create(ctx: SceneContext): void;
  update(dt: number): void;
  dispose(ctx: SceneContext): void;
}

export interface SceneContext {
  player: import('../player/player').Player;
  ui: UIRegistry;
  quests: QuestEngine;
  quality: 'low' | 'high';
  /** HUD 消息通道（场景向玩家提示） */
  hud: { showQuestDone(text: string): void };
}

export interface LoadingOptions {
  /** 加载界面根节点（null 时表示无加载界面） */
  overlay: HTMLElement | null;
  /** 加载文案回调 */
  text: (s: string) => void;
  /** 场景间清理阶段的耗时模拟，用于演示加载界面（真实场景为同步构建） */
  transitionMs?: number;
}

export class SceneManager {
  private renderer: Renderer;
  private camera: THREE.PerspectiveCamera;
  private current: SceneModule | null = null;
  private disposedCount = 0;
  private menuMode = true;
  /** 场景切换串行锁：加载中拒绝再次请求 */
  private loading = false;

  constructor(renderer: Renderer, width: number, height: number) {
    this.renderer = renderer;
    this.camera = new THREE.PerspectiveCamera(55, width / height, 0.1, 600);
  }

  get scene(): THREE.Scene | null {
    return this.current?.scene ?? null;
  }

  /** 当前场景模块（含交互表等）；渲染用 scene，交互/载具用 module。 */
  get module(): SceneModule | null {
    return this.current;
  }

  get camera3(): THREE.PerspectiveCamera {
    return this.camera;
  }

  get playing(): boolean {
    return !this.menuMode;
  }

  private async disposeCurrent(): Promise<void> {
    if (!this.current) return;
    const mod = this.current;
    this.current = null;
    mod.dispose({
      player: this.player!,
      ui: this.ui!,
      quests: this.quests!,
      quality: this.renderer.quality,
      hud: this.hud!,
    });
    this.disposedCount++;
  }

  private player: import('../player/player').Player | null = null;
  private ui: UIRegistry | null = null;
  private quests: QuestEngine | null = null;
  private hud: { showQuestDone(text: string): void } | null = null;

  bindRuntime(
    player: import('../player/player').Player,
    ui: UIRegistry,
    quests: QuestEngine,
    hud: { showQuestDone(text: string): void },
  ): void {
    this.player = player;
    this.ui = ui;
    this.quests = quests;
    this.hud = hud;
  }

  /** 进入场景（先释放旧场景）。返回 false 表示已在加载中。 */
  async enter(mod: SceneModule, quality: 'low' | 'high', opts: LoadingOptions): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      opts.text(`正在前往「${mod.title}」…`);
      await this.disposeCurrent();
      // 让出一帧，加载界面得以呈现（GPU 上传等异步资源的钩子由场景内部 await）
      await new Promise((r) => requestAnimationFrame(r));
      this.current = mod;
      this.menuMode = false;
      mod.create({
        player: this.player!,
        ui: this.ui!,
        quests: this.quests!,
        quality,
        hud: this.hud!,
      });
      opts.text('');
    } finally {
      this.loading = false;
    }
  }

  /** 返回主菜单（删除当前场景，释放资源）。 */
  async backToMenu(opts: LoadingOptions): Promise<void> {
    if (this.loading) return;
    this.loading = true;
    try {
      opts.text('回到主菜单…');
      await this.disposeCurrent();
      await new Promise((r) => requestAnimationFrame(r));
      this.menuMode = true;
      opts.text('');
    } finally {
      this.loading = false;
    }
  }

  update(dt: number): void {
    if (this.current) this.current.update(dt);
  }

  get disposedScenes(): number {
    return this.disposedCount;
  }

  get camera3d(): THREE.PerspectiveCamera {
    return this.camera;
  }
}