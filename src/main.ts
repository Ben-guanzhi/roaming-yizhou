/**
 * 漫游宜州 — 入口：渲染器、输入、场景切换与游戏循环总装。
 */
import * as THREE from 'three';
import { Renderer, isWebGLAvailable } from './core/renderer';
import { SceneManager } from './core/sceneManager';
import { confirmIntent, escIntent, canTogglePhoto, type ModalSnapshot } from './core/gameFlow';
import { loadProgress, saveProgress, clearProgress, type ProgressData } from './core/persistence';
import { CloudClient, mergeProgress, overwriteCloudProgress, API_BASE } from './core/cloud';
import { AccountPanel } from './ui/account';
import { AudioFX, AmbientMusic } from './core/audio';
import { Player } from './player/player';
import { InputController } from './player/inputs';
import { OrbitCamera } from './player/camera';
import { buildUIDOM } from './ui/dom';
import { UIRegistry } from './ui/registry';
import { MenuController } from './ui/menu';
import { DialogController } from './ui/dialog';
import { HudController } from './ui/hud';
import { QuestPanelController } from './ui/questPanel';
import { PauseController, PhotoMode } from './ui/pause';
import { QuestEngine } from './interactions/quests';
import type { QuestDef, QuestStepType } from './interactions/quests';
import { dispatchInteractResult, type InteractEnvironment, type QuestAdvance } from './interactions/dispatch';
import { QUESTS } from './data/quests';
import type { DialogData } from './data/npc';
import { sceneTitle, CHECKIN_LABELS } from './data/scenes';
import { SipailouScene } from './scenes/sipailou';
import { HuaiyuanScene } from './scenes/huaiyuan';
import { XiajianScene } from './scenes/xiajian';
import { MarketScene } from './scenes/market';
import { LongjiScene } from './scenes/longji';
import { FolkGameUI } from './ui/folkgame';
import type { SceneModule } from './core/sceneManager';
import type { InteractionRegistry, InteractResult } from './interactions/registry';
import type { InteractDef } from './core/types';

const $ = <T extends HTMLElement>(sel: string) => document.querySelector<T>(sel)!;

/** 是否已完成启动（启动期错误显示全屏兜底；运行期错误只记控制台，不遮死游戏）。 */
let booted = false;

/** 启动期错误兜底：把异常显示到页面上，避免「纯蓝屏」无法定位。 */
function showFatal(err: unknown): void {
  if (document.getElementById('fatal-overlay')) return;
  const root = document.getElementById('ui-root');
  const box = document.createElement('div');
  box.id = 'fatal-overlay';
  box.style.cssText = 'position:fixed;inset:0;z-index:9999;background:#fdf6e8;color:#8a2a1a;' +
    'font:14px/1.6 monospace;padding:32px;overflow:auto;';
  const msg = err instanceof Error ? `${err.message}\n\n${(err.stack ?? '').split('\n').slice(0, 6).join('\n')}` : String(err);
  box.innerHTML = `<h2 style="margin-bottom:12px">页面启动失败</h2><pre style="white-space:pre-wrap">${msg.replace(/</g, '&lt;')}</pre>` +
    '<p style="margin-top:16px;color:#7a6248">请把这段文字发给开发者，或打开浏览器控制台（F12）查看 Console。</p>';
  (root ?? document.body).appendChild(box);
}

window.addEventListener('error', (e) => {
  if (booted) { console.error('[runtime error]', e.error ?? e.message); return; }
  showFatal(e.error ?? e.message);
}, true);
window.addEventListener('unhandledrejection', (e) => {
  if (booted) { console.error('[unhandledrejection]', e.reason); return; }
  showFatal(e.reason);
});

/** 场景共有的交互注册表访问接口（不依赖具体场景类）。 */
interface InteractiveScene {
  readonly interactions: InteractionRegistry;
  /** 竹筏载具（下枧河实现；其他场景不定义） */
  boardRaft?(): void;
  leaveRaft?(): void;
  onRaftInput?(lateral: number): void;
}

function failWebGL(): void {
  document.getElementById('webgl-error')?.classList.remove('hidden');
}

/** WebGL 上下文丢失（GPU 重置/驱动问题）：提示并尝试在恢复后自动刷新。 */
window.addEventListener('webgl-context-lost', () => {
  const e = document.getElementById('webgl-error');
  if (e) {
    e.querySelector('h2')!.textContent = '画面中断';
    e.querySelector('p')!.textContent = '浏览器重置了图形上下文，正在尝试恢复…';
    e.classList.remove('hidden');
  }
});
window.addEventListener('webgl-context-restored', () => {
  const e = document.getElementById('webgl-error');
  if (e) e.classList.add('hidden');
});

class Game implements InteractEnvironment {
  private renderer: Renderer;
  /** 必须在 buildUIDOM 之后创建（依赖 #menu 等节点），故不放字段初始化器。 */
  private ui!: UIRegistry;
  private player = new Player({
    shirt: 0x4a7d8c, pants: 0x5a4a3a, hair: 0x2a221a, skin: 0xe8c8a8, bag: 0x8a5a34,
    // 游客造型：草帽 + 坎肩 + 腰带（与 NPC 同一套服饰语言）
    hat: 0xc9a06a, vest: 0x3a5a7a, sash: 0x6a4527,
  });
  private input: InputController;
  private camera: OrbitCamera;
  private audio = new AudioFX();
  private ambient = new AmbientMusic();
  /** 必须在 buildUIDOM 之后创建：构造函数向 #ui-root 追加覆盖层，早于 buildUIDOM 会被 innerHTML 清掉。 */
  private folkGame!: FolkGameUI;
  /** 游戏进度与任务引擎：dispatch（InteractEnvironment）直接读写，故为公开字段。 */
  readonly quests: QuestEngine;
  progress: ProgressData = loadProgress();
  private manager: SceneManager;
  private dialog: DialogController;
  private hud: HudController;
  private questPanel: QuestPanelController;
  private pause: PauseController;
  private photo: PhotoMode;
  private currentSceneId = '';
  private clock = new THREE.Clock();
  private interactCooldown = false;
  private statFrames = 0;
  private statLogged = false;
  private menu: MenuController;
  private cloud: CloudClient;
  private account: AccountPanel;
  /** 上次与云端同步到的服务器版本号（冲突检测基线；-1 = 还没有云端版本） */
  private lastCloudVersion = -1;
  /** HUD 任务线版本号：仅在进度/场景变化时重算（避免每帧分配与拼串） */
  private hudRev = 1;
  private lastHudRev = 0;

  constructor() {
    if (!isWebGLAvailable()) failWebGL();
    buildUIDOM(document.getElementById('ui-root')!);
    this.folkGame = new FolkGameUI(this.audio);
    this.ui = new UIRegistry();

    const canvasRoot = document.getElementById('canvas-root')!;
    this.renderer = new Renderer(canvasRoot);
    this.manager = new SceneManager(this.renderer, window.innerWidth, window.innerHeight);
    this.camera = new OrbitCamera(this.manager.camera3d);
    this.quests = new QuestEngine(this.progress);

    this.input = new InputController({
      onInteract: () => this.handleConfirm(),
      onMenu: () => this.handleEsc(),
      onPhoto: () => this.togglePhoto(),
      // 菜单/模态打开时冻结指针视角与滚轮（拍照模式不冻结，允许自由观察）
      isBlocked: () => this.uiBlocksPointer(),
    });

    this.dialog = new DialogController($('#dialog-overlay'), () => this.account.close());
    this.hud = new HudController(() => this.handleConfirm());
    this.questPanel = new QuestPanelController();
    this.pause = new PauseController({
      onResume: () => this.pause.close(),
      onQuest: () => { this.pause.close(); this.questPanel.open(this.activeQuestLines().map((l) => l.quest), this.progress); },
      onToggleSound: () => this.toggleSound(),
      onToggleQuality: () => this.toggleQuality(),
      onBackToMenu: () => { void this.backToMenu(); },
    });
    this.photo = new PhotoMode(
      ['menu', 'loading-overlay', 'hud', 'dialog-overlay', 'quest-panel', 'pause-panel', 'account-panel'],
      () => {},
    );

    this.audio.setEnabled(this.progress.soundOn);
    this.renderer.setQuality(this.progress.quality);
    this.syncMenuButtons();
    this.input.attachJoystick($('#joystick') as unknown as HTMLDivElement, $('#joystick-knob') as unknown as HTMLDivElement);

    this.cloud = new CloudClient(API_BASE, (s) => {
      this.menu.syncState(this.progress, s);
    });

    this.menu = new MenuController($('#menu'), {
      enterScene: (id) => { void this.enterScene(id); },
      onSoundToggle: (on) => this.toggleSound(on),
      onQualityToggle: (q) => this.toggleQuality(q),
      onClear: () => this.clearProgress(),
      onAccount: () => this.account.open(this.cloud.session?.user ?? null),
    });
    this.menu.bind();
    this.menu.syncState(this.progress, this.cloud.session);

    // 账号面板（登录 / 注册 / 登出 / 同步 / 注销）
    this.account = new AccountPanel({
      onLogin: async (username, password, mode) => {
        try {
          const s = mode === 'login'
            ? await this.cloud.login(username, password)
            : await this.cloud.register(username, password);
          // 登录本身已成功：拉取失败不当作登录失败（基线保持 -1，后续推送由服务端冲突保护）
          await this.pullCloud().catch(() => {});
          this.menu.syncState(this.progress, s);
          this.account.refreshUser(s.user);
          return null;
        } catch (e) {
          return (e as Error).message;
        }
      },
      onLogout: async () => {
        await this.cloud.logout();
        this.lastCloudVersion = -1;
        this.menu.syncState(this.progress, null);
        this.account.refreshUser(null);
      },
      onDelete: async (password: string) => {
        await this.cloud.deleteAccount(password);
        this.lastCloudVersion = -1;
        clearProgress();
        this.setProgress(loadProgress());
        this.applySettings();
        this.menu.syncState(this.progress, null);
        this.account.refreshUser(null);
      },
      onSync: async () => {
        const before = this.lastCloudVersion;
        try {
          await this.pullCloud();
        } catch (e) {
          return `同步失败：${(e as Error).message}`;
        }
        if (before === -1 && this.lastCloudVersion === -1) return '云端还没有存档，先玩一会儿再同步。';
        return `已同步（云端版本 v${Math.max(0, this.lastCloudVersion)}）`;
      },
    });

    // 刷新/新设备打开且已有会话时，自动拉取云端并与本地合并
    void this.pullCloud().catch(() => {});

    window.addEventListener('resize', () => this.onResize());
    this.onResize();
    if ('ontouchstart' in window) document.body.classList.add('touch');
    this.ui.showMenu();
    this.loop();
  }

  private onResize(): void {
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.resize(w, h);
    // 相机宽高比同步（否则窗口变化后画面拉伸）
    this.manager.camera3d.aspect = w / Math.max(1, h);
    this.manager.camera3d.updateProjectionMatrix();
  }

  private loop = (): void => {
    requestAnimationFrame(this.loop);
    const dt = Math.min(this.clock.getDelta(), 0.05);

    if (this.manager.playing) {
      this.camera.setOrbit(this.input.cameraYaw, this.input.cameraPitch, this.input.cameraDist);
      // 与 handleConfirm 同一份模态判定：任务面板/账号面板打开时同样冻结移动
      if (!this.anyModalOpen()) {
        if (this.player.isOnRaft) {
          // 竹筏载具：横向输入交给场景，移动由场景 update 驱动
          const scene = this.manager.module as unknown as InteractiveScene | null;
          scene?.onRaftInput?.(this.input.composeMove().moveX);
        } else {
          this.player.update(this.input.composeMove(), this.input.cameraYaw, dt);
        }
      }
      // 暂停时冻结世界（竹筏漂流 / NPC / 云漂移），否则暂停里画面仍在走
      if (!this.pause.isOpen) this.manager.update(dt);
      this.camera.update(this.player, dt);
      this.updateInteractionHud();
      if (this.hudRev !== this.lastHudRev) {
        this.lastHudRev = this.hudRev;
        this.updateQuestHud();
      }
    }
    const scene = this.manager.scene;
    if (scene) this.renderer.render(scene, this.manager.camera3d);
    // 性能自检：进入场景约 2 秒后输出一次 Draw Call / 三角面（控制台，不阻塞）
    if (this.manager.playing && !this.statLogged) {
      this.statFrames++;
      if (this.statFrames >= 120) {
        this.statLogged = true;
        const info = this.renderer.three.info.render;
        const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
        console.info(
          `[perf] ${this.currentSceneId} · drawCalls=${info.calls} · triangles=${info.triangles.toLocaleString()}` +
            (mem ? ` · mem=${Math.round(mem.usedJSHeapSize / 1048576)}MB` : ''),
        );
      }
    }
  };

  private updateInteractionHud(): void {
    const scene = this.manager.module as InteractiveScene | null;
    // 生效半径以 def.radius 为准（不再用固定 2.6 钳制，否则 raft 3.2 / folkgame 3.0 等声明半径失效）
    const def = scene?.interactions?.nearest(this.player.position.x, this.player.position.z) ?? null;
    this.hud.setInteractTarget(def ? def.label : null);
  }

  /** 活动任务线（多线并行）：当前场景任务优先，其余未完成任务按 QUESTS 声明序补齐。 */
  private activeQuestLines(): { quest: QuestDef; hint: string; done: boolean }[] {
    const lines: { quest: QuestDef; hint: string; done: boolean }[] = [];
    const own = QUESTS[this.currentSceneId];
    if (own && !this.quests.isCompleted(own.id)) lines.push({ quest: own, hint: '', done: false });
    for (const quest of Object.values(QUESTS)) {
      if (quest.id === this.currentSceneId) continue;
      if (this.quests.isCompleted(quest.id)) continue;
      lines.push({ quest, hint: '', done: false });
    }
    // 填充当前步提示；跨场景步不在本场景时附去向
    for (const line of lines) {
      const cur = this.quests.current(line.quest.id, line.quest);
      line.hint = cur?.hint ?? line.quest.reward;
      if (!line.done && cur?.scene && cur.scene !== this.currentSceneId) {
        line.hint = `${line.hint}（此步在「${sceneTitle(cur.scene)}」）`;
      }
    }
    return lines;
  }

  private updateQuestHud(): void {
    this.hud.setQuestLines(this.activeQuestLines());
  }

  /** 模态状态快照（供 gameFlow 纯函数决策）。 */
  private modalSnapshot(): ModalSnapshot {
    return {
      playing: this.manager.playing,
      account: this.account.isOpen,
      questPanel: this.questPanel.isOpen,
      folkGame: this.folkGame.isActive,
      dialog: this.dialog.isOpen,
      pause: this.pause.isOpen,
      photo: this.photo.isActive,
    };
  }

  /** 当前是否有模态覆盖层打开（账号面板 / 任务面板 / 民俗小游戏 / 对话 / 暂停 / 拍照）。 */
  private anyModalOpen(): boolean {
    const s = this.modalSnapshot();
    return s.account || s.questPanel || s.folkGame || s.dialog || s.pause || s.photo;
  }

  /** 指针/滚轮是否应冻结：未进入场景或非拍照模态打开时冻结（拍照模式保留自由视角）。 */
  private uiBlocksPointer(): boolean {
    return !this.manager.playing || this.account.isOpen || this.questPanel.isOpen
      || this.folkGame.isActive || this.dialog.isOpen || this.pause.isOpen;
  }

  /** E / 空格 / 交互按钮的统一确认入口：按当前模态分派。 */
  private handleConfirm(): void {
    const action = confirmIntent(this.modalSnapshot());
    if (action === 'advance-dialog') this.dialog.advance();
    else if (action === 'interact') this.handleInteract();
  }

  /** E 键 / 按钮：触发最近交互点。 */
  private handleInteract(): void {
    if (!this.manager.playing || this.anyModalOpen()) return;
    if (this.interactCooldown) return;
    this.interactCooldown = true;
    window.setTimeout(() => { this.interactCooldown = false; }, 350);
    const scene = this.manager.module as InteractiveScene | null;
    const def = scene?.interactions?.nearest(this.player.position.x, this.player.position.z) ?? null;
    if (!def) return;
    this.runInteract(def);
  }

  /**
   * 交互执行（P2-2）：策略层在场景注册表里（数据驱动：kind → handler），
   * main 只按 handler 产出的 InteractResult 执行模态 / 进度 / 存档。
   */
  private runInteract(def: InteractDef): void {
    this.audio.interact();
    const scene = this.manager.module as InteractiveScene | null;
    scene?.interactions.trigger(
      def,
      { def, sceneId: this.currentSceneId },
      (result) => this.handleInteractResult(result),
    );
  }

  /** 策略产出执行：进度写入与任务上报统一走 dispatch（单测覆盖同一入口）。 */
  private handleInteractResult(result: InteractResult): void {
    dispatchInteractResult(result, this);
  }

  // ---- InteractEnvironment 实现 ----

  activeSceneId(): string {
    return this.currentSceneId;
  }

  openDialog(data: DialogData, onDone: (matched?: boolean) => void): void {
    this.dialog.open(data, onDone);
  }

  openFolkGame(game: 'toss' | 'rhythm' | 'memory', onDone: (won: boolean) => void): void {
    this.folkGame.open(game, onDone);
  }

  toggleRaft(): void {
    const scene = this.manager.module as unknown as InteractiveScene;
    if (this.player.isOnRaft) scene.leaveRaft?.();
    else scene.boardRaft?.();
  }

  onCheckin(id: string): void {
    this.hud.showQuestDone(`已打卡：${CHECKIN_LABELS[id] ?? id}`);
  }

  onFolkGameFailed(): void {
    this.hud.showQuestDone('再试一次，圩日不散场。');
  }

  /** 一次事件已写入进度：刷新 HUD、存档、按事件类型播音效，收官任务线报喜。 */
  onAdvanced(stepType: QuestStepType, advance: QuestAdvance): void {
    this.hudRev++;
    this.persist();
    if (stepType === 'perform') this.audio.luandrum();
    if (advance.advanced) this.audio.collect();
    if (advance.completed.length) {
      this.audio.questDone();
      this.hud.showQuestDone(advance.completed.map((q) => q.reward).join('；'));
    }
  }

  /**
   * 拉取云端进度并与本地合并（并集策略，跨设备不丢进度），再把并集写回云端。
   * 仅 404（云端无存档）视为「无基线」；网络/认证错误向上抛出，不冒充无存档。
   */
  private async pullCloud(): Promise<void> {
    const cp = await this.cloud.getProgress();
    if (!cp || !cp.data) {
      this.lastCloudVersion = -1;
      return;
    }
    try {
      const remote = JSON.parse(cp.data) as ProgressData;
      this.setProgress(mergeProgress(this.progress, remote));
      saveProgress(this.progress);
      this.lastCloudVersion = cp.version;
      this.applySettings();
      this.menu.syncState(this.progress, this.cloud.session);
      // 合并结果回写云端：另一设备的独有进度不应只留在本地
      await this.cloud.putProgress(this.progress, this.lastCloudVersion).then((res) => {
        if (res.ok) {
          this.lastCloudVersion = res.version;
          return;
        }
        // 云端在拉取后又被其他设备更新：再合并一次，写回本地，不再递归回写
        if (!res.server.data) return;
        const server = JSON.parse(res.server.data) as ProgressData;
        this.setProgress(mergeProgress(this.progress, server));
        saveProgress(this.progress);
        this.lastCloudVersion = res.server.version;
        this.applySettings();
        this.menu.syncState(this.progress, this.cloud.session);
      }).catch(() => { /* 回写失败：本地已合并，下次 persist 再推 */ });
    } catch {
      /* 云存档损坏则忽略，保留本地 */
    }
  }

  /** 替换进度对象并同步任务引擎（QuestEngine 持有对象引用，不能继续指向游离对象）。 */
  private setProgress(p: ProgressData): void {
    this.progress = p;
    this.quests.setProgress(p);
    this.hudRev++;
  }

  /** 把 progress 里的设置应用到音频/渲染器/菜单按钮（云端拉取、清空、冲突合并后统一调用）。 */
  private applySettings(): void {
    this.audio.setEnabled(this.progress.soundOn);
    this.ambient.setEnabled(this.progress.soundOn);
    this.renderer.setQuality(this.progress.quality);
    this.syncMenuButtons();
  }

  /** 本地保存 + （已登录时）异步推送云端；冲突则合并（基线为上次同步到的服务器版本）。 */
  private persist(): void {
    saveProgress(this.progress);
    if (!this.cloud.session) return;
    void this.cloud.putProgress(this.progress, this.lastCloudVersion).then((res) => {
      if (res.ok) {
        this.lastCloudVersion = res.version;
        return;
      }
      if (!res.server.data) return;
      try {
        const remote = JSON.parse(res.server.data) as ProgressData;
        this.setProgress(mergeProgress(this.progress, remote));
        this.lastCloudVersion = res.server.version;
        saveProgress(this.progress);
        this.applySettings();
        this.menu.syncState(this.progress, this.cloud.session);
        // 把合并后的并集再推回云端，避免跨设备合并结果只留在本地
        this.cloud.putProgress(this.progress, this.lastCloudVersion).then((res2) => {
          if (res2.ok) { this.lastCloudVersion = res2.version; }
          else if (res2.server.data) {
            const server2 = JSON.parse(res2.server.data) as ProgressData;
            this.setProgress(mergeProgress(this.progress, server2));
            saveProgress(this.progress);
            this.lastCloudVersion = res2.server.version;
            this.applySettings();
            this.menu.syncState(this.progress, this.cloud.session);
          }
        }).catch(() => {});
      } catch {
        /* ignore */
      }
    }).catch(() => { /* 网络失败：本地已存，下次再同步 */ });
  }

  private toggleSound(on?: boolean): void {
    const next = on ?? !this.progress.soundOn;
    this.progress.soundOn = next;
    this.audio.setEnabled(next);
    this.ambient.setEnabled(next);
    this.persist();
    if (next) this.audio.interact();
    this.syncMenuButtons();
  }

  private toggleQuality(q?: 'low' | 'high'): void {
    const next = q ?? (this.progress.quality === 'low' ? 'high' : 'low');
    this.progress.quality = next;
    this.renderer.setQuality(next);
    this.manager.module?.setQuality?.(next);
    this.persist();
    this.syncMenuButtons();
  }

  private syncMenuButtons(): void {
    const soundLabel = this.progress.soundOn ? '声音：开' : '声音：关';
    const qualityLabel = this.progress.quality === 'low' ? '画质：低' : '画质：高';
    // 主菜单与暂停面板各有一对开关按钮，两边必须同步（否则暂停里切换后按钮文字不变）
    for (const sel of ['#btn-sound', '#btn-sound2']) {
      const b = $(sel);
      if (b) b.textContent = soundLabel;
    }
    for (const sel of ['#btn-quality', '#btn-quality2']) {
      const q = $(sel);
      if (q) q.textContent = qualityLabel;
    }
  }

  private clearProgress(): void {
    clearProgress();
    this.setProgress(loadProgress());
    this.applySettings();
    this.menu.syncState(this.progress);
    if (!this.cloud.session) return;
    // 已登录：清空也要落到云端，否则刷新后自动拉取会把旧进度合并回来。
    // 基线未知（-1）或过期时 overwriteCloudProgress 会借服务端 409 返回的版本再推一次。
    const snapshot = this.progress;
    void overwriteCloudProgress(this.cloud, snapshot, this.lastCloudVersion)
      .then((v) => { if (v !== null) this.lastCloudVersion = v; })
      .catch(() => { /* 离线：本地已清空；联网后同步前云端旧档仍可能被拉回 */ });
  }

  private loadingUI() {
    return {
      overlay: $('#loading-overlay'),
      text: (s: string) => {
        const p = $('#loading-overlay p');
        if (p) p.textContent = s;
      },
    };
  }

  private async enterScene(id: string): Promise<void> {
    this.audio.unlock();
    this.ui.hideMenu();
    this.ui.showLoading('正在前往…');
    const scene = this.buildScene(id);
    this.currentSceneId = id;
    this.hudRev++;
    this.statFrames = 0;
    this.statLogged = false;
    this.manager.bindRuntime(this.player, this.ui, this.quests, this.hud);
    await this.manager.enter(scene, this.progress.quality, this.loadingUI());
    this.manager.scene?.add(this.player.root);
    this.ui.hideLoading();
    this.hud.show();
    // 场景环境音乐（与音效开关联动）
    this.folkGame.close();
    this.ambient.stop();
    this.ambient.start(id as 'sipailou' | 'huaiyuan' | 'xiajian' | 'market' | 'longji');
  }

  /** 场景构建（阶段 3 下枧河实现后补齐）。 */
  private buildScene(id: string): SceneModule {
    switch (id) {
      case 'huaiyuan': return new HuaiyuanScene();
      case 'xiajian': return new XiajianScene();
      case 'market': return new MarketScene();
      case 'longji': return new LongjiScene();
      default: return new SipailouScene();
    }
  }

  private async backToMenu(): Promise<void> {
    this.pause.close();
    this.questPanel.hide();
    this.dialog.close();
    this.hud.hide();
    this.folkGame.close();
    this.ambient.stop();
    this.ui.showLoading('回到主菜单…');
    await this.manager.backToMenu(this.loadingUI());
    this.ui.hideLoading();
    this.ui.showMenu();
    this.menu.syncState(this.progress);
  }

  /** Esc 统一分派：按「最上层模态优先」关闭，无任何模态时开/关暂停面板（不叠加）。 */
  private handleEsc(): void {
    switch (escIntent(this.modalSnapshot())) {
      case 'close-account': this.account.close(); break;
      case 'close-quest': this.questPanel.hide(); break;
      case 'close-folk': this.folkGame.close(); break;
      case 'close-dialog': this.dialog.close(); break;
      case 'exit-photo': this.photo.set(false); break;
      case 'toggle-pause':
        if (this.pause.isOpen) this.pause.close();
        else this.pause.open(this.progress);
        break;
      default: break;
    }
  }

  /** P 键：拍照模式开关；其他模态打开时不切换（避免输入中误触/叠加）。 */
  private togglePhoto(): void {
    if (!canTogglePhoto(this.modalSnapshot())) return;
    this.photo.toggle();
  }
}

try {
  new Game();
  booted = true;
} catch (err) {
  showFatal(err);
}