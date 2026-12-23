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
 * 复刻 main.ts 的封锁链接线（不改生产代码）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AccountPanel } from '../src/ui/account';
import { DialogController } from '../src/ui/dialog';
import { InputController } from '../src/player/inputs';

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

  it('封锁链：账号面板打开时按 E 不推进对话、不触发交互（复刻 main.handleConfirm 分派）', () => {
    const account = new AccountPanel({
      onLogin: async () => null, onLogout: async () => {}, onDelete: async () => {}, onSync: async () => '',
    });
    const dialog = new DialogController(reg.get('dialog-overlay') as unknown as HTMLElement, () => account.close());
    let interacted = 0;
    // 复刻 main.ts：handleConfirm = 对话打开→advance；其余模态→拦截；否则→交互
    const handleConfirm = (): void => {
      if (dialog.isOpen) { dialog.advance(); return; }
      if (account.isOpen) return;
      interacted++;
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