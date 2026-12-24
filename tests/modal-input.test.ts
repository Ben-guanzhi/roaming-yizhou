/**
 * 模态互斥与输入守卫回归测试（P0-2 / P0-3）。
 *
 * 背景缺陷：
 *  - P0-2：账号面板不在封锁链中——面板打开时按 E 隔着模态盲按推进对话；
 *          ESC 在多数模态打开时只开关暂停，形成双面板叠加。
 *  - P0-3：keydown 无 e.repeat 守卫（长按 ESC 连发开合暂停）、无焦点过滤
 *          （登录框打 WASD 驱动角色移动、空格被 preventDefault）。
 *
 * 用最小 DOM stub 驱动真实的 AccountPanel / DialogController / InputController，
 * 分派规则直接调用生产 gameFlow 纯函数（main.ts 使用同一份），不再复刻 if 链。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AccountPanel } from '../src/ui/account';
import { DialogController } from '../src/ui/dialog';
import { InputController } from '../src/player/inputs';
import { confirmIntent, escIntent, canTogglePhoto, type ModalSnapshot } from '../src/core/gameFlow';

/** classList stub（面板/对话用 hidden）。 */
class CL {
  private s = new Set<string>();
  add(c: string): void { this.s.add(c); }
  remove(c: string): void { this.s.delete(c); }
  contains(c: string): boolean { return this.s.has(c); }
}

/** 根元素 stub：classList + 事件记录 + querySelector 返回注册表节点或 innerHTML 注入的子节点。 */
class ElStub {
  classList = new CL();
  private listeners = new Map<string, Array<(e: unknown) => void>>();
  /** innerHTML 注入的子节点注册表（account.renderAuth 等动态生成的 id）。 */
  private dynamic = new Map<string, ElStub>();
  private _innerHTML = '';
  constructor(public id: string, private reg: Map<string, ElStub>) {}
  get innerHTML(): string { return this._innerHTML; }
  set innerHTML(html: string): void {
    this._innerHTML = html;
    // 动态子节点：按 id="…" 注入注册表（足够驱动 renderAuth 的查询）
    this.dynamic.clear();
    const re = /id="([\w-]+)"/g;
    let m: RegExpExecArray | null;
    while ((m = re.exec(html)) !== null) {
      this.dynamic.set(m[1]!, new ElStub(m[1]!, this.reg));
    }
  }
  addEventListener(type: string, fn: (e: unknown) => void): void {
    const list = this.listeners.get(type) ?? [];
    list.push(fn);
    this.listeners.set(type, list);
  }
  querySelector<T>(sel: string): T | null {
    const key = sel.replace(/^#/, '');
    return (this.reg.get(key) ?? this.dynamic.get(key) ?? null) as unknown as T | null;
  }
  querySelectorAll<T>(): T[] { return []; }
  /** 触发本节点上某类型的监听器（e.target 由调用方注入）。 */
  fire(type: string, e: unknown): void {
    for (const fn of this.listeners.get(type) ?? []) fn(e);
  }
}

function makeReg(): Map<string, ElStub> {
  const reg = new Map<string, ElStub>();
  for (const id of ['account-panel', 'account-body', 'account-close', 'dialog-overlay',
    'dialog-speaker', 'dialog-text', 'dialog-options', 'dialog-next']) {
    reg.set(id, new ElStub(id, reg));
  }
  // 覆盖层初始隐藏（与 index.html 的 class="hidden" 初始态一致），否则 isOpen 恒真
  for (const id of ['account-panel', 'dialog-overlay']) {
    reg.get(id)!.classList.add('hidden');
  }
  return reg;
}

/** window stub：记录 keydown/keyup 监听器供触发。 */
interface WinStub {
  addEventListener(type: string, fn: (e: unknown) => void): void;
  fire(type: string, e: unknown): void;
}

function makeWin(): WinStub {
  const handlers = new Map<string, Array<(e: unknown) => void>>();
  return {
    addEventListener(type: string, fn: (e: unknown) => void): void {
      const list = handlers.get(type) ?? [];
      list.push(fn);
      handlers.set(type, list);
    },
    fire(type: string, e: unknown): void {
      for (const fn of handlers.get(type) ?? []) fn(e);
    },
  };
}

describe('模态互斥与输入守卫（真实控制器 + DOM stub）', () => {
  let reg: Map<string, ElStub>;
  let win: WinStub;
  let activeElement: { tagName: string } | null;

  beforeEach(() => {
    reg = makeReg();
    win = makeWin();
    activeElement = null;
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', {
      querySelector: (sel: string): unknown => reg.get(sel.replace(/^#/, '')) ?? null,
      querySelectorAll: (): unknown[] => [],
      get activeElement(): unknown { return activeElement; },
    });
  });

  // ---- P0-2：账号面板与对话互斥 ----

  it('账号面板打开时打开对话 → 面板自动收起（对话不被遮罩吞掉）', () => {
    const account = new AccountPanel({
      onLogin: async () => null, onLogout: async () => {}, onDelete: async () => {}, onSync: async () => '',
    });
    const dialog = new DialogController(reg.get('dialog-overlay') as unknown as HTMLElement, () => account.close());
    account.open(null);
    expect(account.isOpen).toBe(true);
    dialog.open({ mode: 'sequence', lines: [{ speaker: '阿婆', text: '你好' }] });
    expect(account.isOpen).toBe(false);
    expect(dialog.isOpen).toBe(true);
  });

  it('封锁链（生产 gameFlow）：账号面板打开时按 E 不推进对话、不触发交互', () => {
    const account = new AccountPanel({
      onLogin: async () => null, onLogout: async () => {}, onDelete: async () => {}, onSync: async () => '',
    });
    const dialog = new DialogController(reg.get('dialog-overlay') as unknown as HTMLElement, () => account.close());
    let interacted = 0;
    const snapshot = (): ModalSnapshot => ({
      playing: true, account: account.isOpen, questPanel: false, folkGame: false,
      dialog: dialog.isOpen, pause: false, photo: false,
    });
    // 与 main.handleConfirm 同构：决策来自 gameFlow.confirmIntent，此处只执行动作
    const handleConfirm = (): void => {
      const action = confirmIntent(snapshot());
      if (action === 'advance-dialog') dialog.advance();
      else if (action === 'interact') interacted++;
    };
    account.open(null);
    handleConfirm();
    expect(interacted).toBe(0); // 账号面板封锁交互
    dialog.open({ mode: 'sequence', lines: [{ speaker: '阿婆', text: '你好' }, { speaker: '阿婆', text: '再见' }] });
    handleConfirm(); // 对话优先：推进到第 2 条（面板已被 open 收起）；对话打开时不计交互
    expect(account.isOpen).toBe(false);
    expect(dialog.isOpen).toBe(true);
    handleConfirm(); // 越过末行 → finish 关闭（2 行对话共需 2 次 advance）
    expect(dialog.isOpen).toBe(false);
    handleConfirm(); // 无模态 → 正常交互
    expect(interacted).toBe(1); // 仅这次计入；对话推进不计交互
  });

  // ---- 模态决策矩阵（生产 gameFlow 纯函数） ----

  const base = (): ModalSnapshot => ({
    playing: true, account: false, questPanel: false, folkGame: false, dialog: false, pause: false, photo: false,
  });

  it('confirmIntent：对话优先；其余模态封锁；非游玩 ignore', () => {
    expect(confirmIntent(base())).toBe('interact');
    expect(confirmIntent({ ...base(), dialog: true })).toBe('advance-dialog');
    expect(confirmIntent({ ...base(), dialog: true, account: true })).toBe('advance-dialog'); // 对话在最上层
    expect(confirmIntent({ ...base(), account: true })).toBe('ignore');
    expect(confirmIntent({ ...base(), questPanel: true })).toBe('ignore');
    expect(confirmIntent({ ...base(), folkGame: true })).toBe('ignore');
    expect(confirmIntent({ ...base(), pause: true })).toBe('ignore');
    expect(confirmIntent({ ...base(), photo: true })).toBe('ignore');
    expect(confirmIntent({ ...base(), playing: false })).toBe('ignore');
  });

  it('escIntent：按账号 > 任务 > 小游戏 > 对话 > 拍照 > 暂停的优先级关闭', () => {
    expect(escIntent(base())).toBe('toggle-pause');
    expect(escIntent({ ...base(), pause: true })).toBe('toggle-pause');
    expect(escIntent({ ...base(), pause: true, photo: true })).toBe('exit-photo');
    expect(escIntent({ ...base(), pause: true, photo: true, dialog: true })).toBe('close-dialog');
    const folk = { ...base(), pause: true, photo: true, dialog: true, folkGame: true };
    expect(escIntent(folk)).toBe('close-folk');
    expect(escIntent({ ...folk, questPanel: true })).toBe('close-quest');
    expect(escIntent({ ...folk, questPanel: true, account: true })).toBe('close-account');
    expect(escIntent({ ...base(), account: true, playing: false })).toBe('ignore');
    expect(escIntent({ ...base(), playing: false })).toBe('ignore');
  });

  it('canTogglePhoto：仅游玩中且无其它模态时允许；拍照态可再按 P 关闭', () => {
    expect(canTogglePhoto(base())).toBe(true);
    expect(canTogglePhoto({ ...base(), photo: true })).toBe(true);
    expect(canTogglePhoto({ ...base(), playing: false })).toBe(false);
    expect(canTogglePhoto({ ...base(), account: true })).toBe(false);
    expect(canTogglePhoto({ ...base(), questPanel: true })).toBe(false);
    expect(canTogglePhoto({ ...base(), dialog: true })).toBe(false);
    expect(canTogglePhoto({ ...base(), folkGame: true })).toBe(false);
    expect(canTogglePhoto({ ...base(), pause: true })).toBe(false);
  });

  // ---- P0-3：repeat 守卫与焦点过滤 ----

  const key = (code: string, extra: Partial<{ repeat: boolean }> = {}): { code: string; repeat: boolean; preventDefault: () => void } => ({
    code, repeat: extra.repeat ?? false, preventDefault: () => {},
  });

  it('长按重复（e.repeat）不触发交互/菜单/拍照', () => {
    let n = 0;
    const input = new InputController({
      onInteract: () => { n++; }, onMenu: () => { n++; }, onPhoto: () => { n++; },
    });
    win.fire('keydown', key('KeyE', { repeat: true }));
    win.fire('keydown', key('Escape', { repeat: true }));
    win.fire('keydown', key('KeyP', { repeat: true }));
    expect(n).toBe(0);
    win.fire('keydown', key('KeyE')); // 非重复 → 正常触发
    expect(n).toBe(1);
  });

  it('焦点在输入框时：游戏键不触发、WASD 不驱动移动', () => {
    activeElement = { tagName: 'INPUT' };
    let n = 0;
    const input = new InputController({
      onInteract: () => { n++; }, onMenu: () => { n++; }, onPhoto: () => { n++; },
    });
    win.fire('keydown', key('KeyE'));
    win.fire('keydown', key('KeyW'));
    win.fire('keydown', key('Space'));
    expect(n).toBe(0); // 输入中：交互/菜单/拍照全部让位
    const move = input.composeMove();
    expect(move.moveX).toBe(0);
    expect(move.moveZ).toBe(0); // WASD 不驱动角色
    activeElement = null;
    win.fire('keydown', key('KeyE'));
    expect(n).toBe(1); // 焦点离开输入框 → 恢复
  });

  it('焦点不在输入框时：WASD 正常驱动移动（守卫不误伤）', () => {
    const input = new InputController({
      onInteract: () => {}, onMenu: () => {}, onPhoto: () => {},
    });
    win.fire('keydown', key('KeyW'));
    win.fire('keydown', key('KeyD'));
    const move = input.composeMove();
    expect(move.moveZ).toBeLessThan(0); // W = 前
    expect(move.moveX).toBeGreaterThan(0); // D = 右
  });
});