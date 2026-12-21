/**
 * 声音开关双按钮同步回归测试。
 *
 * 不变量：主菜单 #btn-sound 与暂停面板 #btn-sound2 的文字，
 * 无论从哪一侧点击、无论当前 soundOn 为何，永远由同一份 progress 驱动，
 * 不得出现「一处显示开、另一处显示关」的分叉。
 *
 * 用最小 DOM stub 驱动真实的 MenuController / PauseController，
 * 复刻 main.ts 里 toggleSound → syncMenuButtons 的接线（不改生产代码）。
 */
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MenuController, type MenuHooks } from '../src/ui/menu';
import { PauseController, type PauseHooks } from '../src/ui/pause';
import type { ProgressData } from '../src/core/persistence';

type Listener = () => void;

/** 够用的按钮 stub：textContent 可读写，addEventListener 记录并按 click 触发。 */
class Btn {
  textContent: string | null = '';
  private listeners: Listener[] = [];
  constructor(public id: string, initial = '') {
    this.textContent = initial;
  }
  addEventListener(_type: string, fn: Listener): void {
    this.listeners.push(fn);
  }
  click(): void {
    for (const fn of this.listeners) fn();
  }
  get dataset(): { scene?: string } {
    return {};
  }
  querySelectorAll(): Btn[] {
    return [];
  }
}

/** classList stub（pause.open/close 用 hidden）。 */
class CL {
  private s = new Set<string>();
  add(c: string): void { this.s.add(c); }
  remove(c: string): void { this.s.delete(c); }
  contains(c: string): boolean { return this.s.has(c); }
}

/** 根元素 stub：querySelector 返回全局注册表里的按钮。 */
class RootStub {
  classList = new CL();
  constructor(private reg: Map<string, Btn>) {}
  querySelector<T>(sel: string): T | null {
    return (this.reg.get(sel.replace(/^#/, '')) as unknown as T) ?? null;
  }
  querySelectorAll<T>(): T[] {
    return [];
  }
  addEventListener(): void {}
}

const soundLabel = (on: boolean): string => (on ? '声音：开' : '声音：关');

describe('声音按钮双端同步（真实控制器 + DOM stub）', () => {
  let progress: ProgressData;
  let soundBtn: Btn;
  let sound2Btn: Btn;
  let reg: Map<string, Btn>;
  let pause: PauseController;
  let menu: MenuController;

  /** 复刻 main.ts：toggleSound(on?) 更新 progress 后统一 syncMenuButtons。 */
  const toggleSound = (on?: boolean): void => {
    const next = on ?? !progress.soundOn;
    progress.soundOn = next;
    syncMenuButtons();
  };
  const syncMenuButtons = (): void => {
    const label = soundLabel(progress.soundOn);
    soundBtn.textContent = label;
    sound2Btn.textContent = label;
  };

  beforeEach(() => {
    progress = {
      soundOn: true,
      quality: 'high',
      checkins: [], collected: [], visited: [], performed: [], folkGames: [],
      quests: {}, questSteps: {},
    };
    soundBtn = new Btn('btn-sound');
    sound2Btn = new Btn('btn-sound2');
    reg = new Map([
      ['btn-sound', soundBtn],
      ['btn-sound2', sound2Btn],
      ['btn-quality', new Btn('btn-quality')],
      ['btn-quality2', new Btn('btn-quality2')],
      ['btn-account', new Btn('btn-account')],
      ['btn-clear', new Btn('btn-clear')],
      ['btn-resume', new Btn('btn-resume')],
      ['btn-quest', new Btn('btn-quest')],
      ['btn-back', new Btn('btn-back')],
      ['pause-panel', new Btn('pause-panel') as unknown as Btn],
    ]);

    // 用 stub 替换全局 document，满足两个控制器构造函数里的 document.querySelector。
    vi.stubGlobal('document', {
      querySelector: (sel: string): unknown => {
        const key = sel.replace(/^#/, '');
        if (key === 'pause-panel') return Object.assign(new RootStub(reg), { classList: new CL() });
        return reg.get(key) ?? null;
      },
      querySelectorAll: (): unknown[] => [],
      addEventListener: (): void => {},
    });
    vi.stubGlobal('window', { confirm: () => false });

    const menuHooks: MenuHooks = {
      enterScene: () => {}, onSoundToggle: (on) => toggleSound(on),
      onQualityToggle: () => {}, onClear: () => {}, onAccount: () => {},
    };
    const pauseHooks: PauseHooks = {
      onResume: () => {}, onQuest: () => {},
      onToggleSound: () => toggleSound(),
      onToggleQuality: () => {}, onBackToMenu: () => {},
    };
    menu = new MenuController(new RootStub(reg) as unknown as HTMLElement, menuHooks);
    menu.bind();
    pause = new PauseController(pauseHooks);
  });

  const assertSynced = (): void => {
    expect(soundBtn.textContent).toBe(sound2Btn.textContent);
    expect(soundBtn.textContent).toBe(soundLabel(progress.soundOn));
  };

  it('初始同步：syncMenuButtons 把两端写成同一文字', () => {
    syncMenuButtons();
    assertSynced();
  });

  it('主菜单点击 → 两端同步翻转（开→关）', () => {
    syncMenuButtons();
    soundBtn.click(); // menu.ts 读文字判 on → onSoundToggle(false) → 自改文字
    expect(progress.soundOn).toBe(false);
    assertSynced();
  });

  it('主菜单点击 → 两端同步翻转（关→开）', () => {
    progress.soundOn = false;
    syncMenuButtons();
    soundBtn.click();
    expect(progress.soundOn).toBe(true);
    assertSynced();
  });

  it('暂停面板点击 → 两端同步翻转（开→关）', () => {
    syncMenuButtons();
    pause.open(progress);
    sound2Btn.click(); // pause.ts → onToggleSound() → toggleSound() 无参取反
    expect(progress.soundOn).toBe(false);
    assertSynced();
  });

  it('交替点击两端多次 —— 文字始终不扩散（无「界面关/菜单开」分叉）', () => {
    syncMenuButtons();
    const seq: Array<'menu' | 'pause'> = ['pause', 'menu', 'menu', 'pause', 'pause', 'menu'];
    for (const side of seq) {
      if (side === 'menu') soundBtn.click();
      else { pause.open(progress); sound2Btn.click(); }
      assertSynced();
    }
  });
});
