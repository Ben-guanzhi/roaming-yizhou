/**
 * 指针输入边界回归：
 *  - 桌面左半屏可拖动视角（不再被摇杆逻辑吞掉）
 *  - UI 根(#ui-root)内点击不进入视角拖拽
 *  - isBlocked 冻结拖拽/摇杆/滚轮，并清理进行中的拖拽
 *  - 摇杆隐藏(rect 全 0)时不得产生 NaN 移动向量
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { InputController } from '../src/player/inputs';
import { FakeEl } from './helpers/fakeDom';

interface WinStub {
  innerWidth: number;
  addEventListener(type: string, fn: (e: unknown) => void): void;
  fire(type: string, e: unknown): void;
}

function makeWin(): WinStub {
  const handlers = new Map<string, Array<(e: unknown) => void>>();
  return {
    innerWidth: 1000,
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

const pointer = (pointerId: number, clientX: number, clientY: number, target?: unknown): unknown => ({
  pointerId, clientX, clientY, target,
});

describe('指针输入边界', () => {
  let win: WinStub;

  beforeEach(() => {
    win = makeWin();
    vi.stubGlobal('window', win);
    vi.stubGlobal('document', { activeElement: null });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('桌面未显示摇杆时：左半屏按下同样可拖动视角', () => {
    const input = new InputController({ onInteract: () => {}, onMenu: () => {}, onPhoto: () => {} });
    win.fire('pointerdown', pointer(1, 100, 300));
    win.fire('pointermove', pointer(1, 150, 300));
    expect(Math.abs(input.cameraYaw)).toBeGreaterThan(0);
  });

  it('点击 #ui-root 内的元素不进入视角拖拽', () => {
    const input = new InputController({ onInteract: () => {}, onMenu: () => {}, onPhoto: () => {} });
    const uiTarget = { closest: (sel: string) => (sel === '#ui-root' ? {} : null) };
    win.fire('pointerdown', pointer(1, 800, 300, uiTarget));
    win.fire('pointermove', pointer(1, 900, 300));
    expect(input.cameraYaw).toBe(0);
  });

  it('isBlocked=true 时冻结拖拽与滚轮，并清理进行中的拖拽', () => {
    let blocked = false;
    const input = new InputController({
      onInteract: () => {}, onMenu: () => {}, onPhoto: () => {},
      isBlocked: () => blocked,
    });
    const dist0 = input.cameraDist;
    blocked = true;
    win.fire('pointerdown', pointer(1, 800, 300));
    win.fire('pointermove', pointer(1, 900, 300));
    win.fire('wheel', { deltaY: 200 });
    expect(input.cameraYaw).toBe(0);
    expect(input.cameraDist).toBe(dist0);

    // 未阻塞时起拖 → 阻塞期间 move 不得累积，且拖拽被取消
    blocked = false;
    win.fire('pointerdown', pointer(2, 800, 300));
    blocked = true;
    win.fire('pointermove', pointer(2, 900, 300));
    blocked = false;
    win.fire('pointermove', pointer(2, 950, 300));
    expect(input.cameraYaw).toBe(0);
  });

  it('直接按在摇杆元素上也能驱动摇杆（不被 #ui-root 排除）', () => {
    const input = new InputController({ onInteract: () => {}, onMenu: () => {}, onPhoto: () => {} });
    const joy = new FakeEl('DIV');
    joy.className = 'joystick';
    joy.rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 };
    input.attachJoystick(joy as unknown as HTMLDivElement, new FakeEl('DIV') as unknown as HTMLDivElement);
    const target = {
      closest: (sel: string) => {
        if (sel === '#ui-root') return {};
        if (sel === '.joystick') return joy;
        return null;
      },
    };
    win.fire('pointerdown', pointer(1, 500, 50, target)); // 即使在右半屏，按在摇杆上也走摇杆
    expect(input.composeMove().moveX).toBeGreaterThan(0);
  });

  it('摇杆中途隐藏(rect 变 0)：移动向量回到 0，不产生 NaN', () => {
    const input = new InputController({ onInteract: () => {}, onMenu: () => {}, onPhoto: () => {} });
    const joy = new FakeEl('DIV');
    joy.rect = { left: 0, top: 0, width: 100, height: 100, right: 100, bottom: 100 };
    input.attachJoystick(joy as unknown as HTMLDivElement, new FakeEl('DIV') as unknown as HTMLDivElement);
    win.fire('pointerdown', pointer(1, 90, 50));
    expect(input.composeMove().moveX).toBeGreaterThan(0);
    joy.rect = { left: 0, top: 0, width: 0, height: 0, right: 0, bottom: 0 };
    win.fire('pointermove', pointer(1, 95, 50));
    const m = input.composeMove();
    expect(Number.isNaN(m.moveX)).toBe(false);
    expect(Number.isNaN(m.moveZ)).toBe(false);
    expect(m).toEqual({ moveX: 0, moveZ: 0 });
  });
});
