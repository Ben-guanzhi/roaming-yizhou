/**
 * 输入系统：桌面键鼠 + 移动端虚拟摇杆/视角拖拽，统一输出 MoveInput。
 * 交互绑定 E / 空格 / 按钮；菜单 Esc；拍照 P。
 */
import type { MoveInput } from './player';
import { TOUCH_CFG, stickVector, lookDelta } from '../data/touch';

export interface InputCallbacks {
  onInteract: () => void;
  onMenu: () => void;
  onPhoto: () => void;
  /** 返回 true 时冻结视角拖拽/滚轮/摇杆（菜单或非拍照模态打开、未进入场景）。 */
  isBlocked?: () => boolean;
}

export class InputController {
  private keys = new Set<string>();
  private move: MoveInput = { moveX: 0, moveZ: 0 };
  /** 左半屏虚拟摇杆（移动端），输出 -1..1 */
  private stick = { x: 0, y: 0, active: false };
  private joystickEl: HTMLDivElement | null = null;
  private stickDot: HTMLDivElement | null = null;
  private stickId: number | null = null;
  private lookDrag: { id: number; x: number; y: number } | null = null;
  private camYaw = 0;
  private camPitch = 0.55;
  private camDist = 9;
  private cb: InputCallbacks;

  constructor(cb: InputCallbacks) {
    this.cb = cb;
    this.bindKeyboard();
    this.bindPointer();
  }

  get moveInput(): MoveInput {
    return this.move;
  }

  get cameraYaw(): number {
    return this.camYaw;
  }

  get cameraPitch(): number {
    return this.camPitch;
  }

  get cameraDist(): number {
    return this.camDist;
  }

  /** 桌面键 WASD/方向键 */
  updateMoveFromKeys(): void {
    let x = 0;
    let z = 0;
    if (this.keys.has('KeyW') || this.keys.has('ArrowUp')) z -= 1;
    if (this.keys.has('KeyS') || this.keys.has('ArrowDown')) z += 1;
    if (this.keys.has('KeyA') || this.keys.has('ArrowLeft')) x -= 1;
    if (this.keys.has('KeyD') || this.keys.has('ArrowRight')) x += 1;
    const m = Math.hypot(x, z);
    if (m > 0) { x /= m; z /= m; }
    this.move = { moveX: x, moveZ: z };
  }

  /** 设置移动端摇杆向量（x 右正、y 上正）。 */
  setStick(x: number, y: number): void {
    this.stick.x = x;
    this.stick.y = y;
    this.stick.active = Math.hypot(x, y) > TOUCH_CFG.stickDeadzone;
  }

  attachJoystick(el: HTMLDivElement, dot: HTMLDivElement): void {
    this.joystickEl = el;
    this.stickDot = dot;
  }

  private bindKeyboard(): void {
    window.addEventListener('keydown', (e) => {
      // OS 长按重复不触发游戏动作（否则 ESC 长按连发开合暂停、E 连打）
      if (e.repeat) return;
      // 焦点在输入控件（账号面板等模态表单）时：不拦截游戏键、不驱动角色移动
      if (this.isTyping()) return;
      if (e.code === 'KeyE' || e.code === 'Space') {
        this.cb.onInteract();
        e.preventDefault();
      } else if (e.code === 'Escape') {
        this.cb.onMenu();
      } else if (e.code === 'KeyP') {
        this.cb.onPhoto();
      }
      this.keys.add(e.code);
    });
    window.addEventListener('keyup', (e) => {
      this.keys.delete(e.code);
    });
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.stick.active = false;
    });
  }

  /** 当前焦点是否在文本输入控件中（是 → 游戏键盘输入全部让位）。 */
  private isTyping(): boolean {
    const el = typeof document !== 'undefined' ? document.activeElement : null;
    if (!el || !el.tagName) return false;
    const tag = el.tagName.toUpperCase();
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (el as HTMLElement).isContentEditable === true;
  }

  private bindPointer(): void {
    window.addEventListener('pointerdown', (e) => {
      if (this.cb.isBlocked?.()) return;
      const target = e.target as HTMLElement | null;
      // 摇杆本体(可交互)除外的 #ui-root 元素不进入视角拖拽/摇杆
      const onJoystick = !!target && typeof target.closest === 'function' && target.closest('.joystick') !== null;
      if (!onJoystick && target && typeof target.closest === 'function' && target.closest('#ui-root')) return;
      const w = window.innerWidth;
      // 仅当虚拟摇杆实际显示(移动端 body.touch)时启用左半屏摇杆;桌面端左半屏也可拖动视角
      const joystickVisible = !!this.joystickEl && this.joystickEl.getBoundingClientRect().width > 0;
      if (joystickVisible && (onJoystick || (w > 0 && e.clientX < w * 0.4))) {
        this.stickId = e.pointerId;
        this.joystickTouch(e.clientX, e.clientY);
      } else {
        this.lookDrag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      }
    });
    window.addEventListener('pointermove', (e) => {
      if (this.cb.isBlocked?.()) {
        if (this.lookDrag || this.stickId !== null) {
          this.lookDrag = null;
          this.stickId = null;
          this.setStick(0, 0);
        }
        return;
      }
      if (this.lookDrag && e.pointerId === this.lookDrag.id) {
        const d = lookDelta(e.clientX - this.lookDrag.x, e.clientY - this.lookDrag.y, this.camPitch);
        this.camYaw += d.yaw;
        this.camPitch = d.pitch;
        this.lookDrag.x = e.clientX;
        this.lookDrag.y = e.clientY;
      }
      if (this.stickId === e.pointerId) {
        this.joystickTouch(e.clientX, e.clientY);
      }
    });
    const end = (e: PointerEvent) => {
      if (this.lookDrag && e.pointerId === this.lookDrag.id) {
        this.lookDrag = null;
      }
      if (this.stickId === e.pointerId) {
        this.stickId = null;
        this.setStick(0, 0);
      }
    };
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    // 滚轮缩放
    window.addEventListener('wheel', (e) => {
      if (this.cb.isBlocked?.()) return;
      this.camDist = THREE_clamp(this.camDist + e.deltaY * TOUCH_CFG.wheelPerDelta, TOUCH_CFG.distMin, TOUCH_CFG.distMax);
    }, { passive: true });
  }

  /** 摇杆跟随手指：以按下点为圆心，半径 R 内夹紧。 */
  private joystickTouch(cx: number, cy: number): void {
    if (!this.joystickEl || this.stickId === null) return;
    const rect = this.joystickEl.getBoundingClientRect();
    const ox = rect.left + rect.width / 2;
    const oy = rect.top + rect.height / 2;
    const R = rect.width / 2;
    // 摇杆隐藏时 rect 全 0：不得把 0/0(NaN) 写进移动向量
    if (!(R > 0)) {
      this.setStick(0, 0);
      return;
    }
    const v = stickVector((cx - ox) / R, (cy - oy) / R);
    this.setStick(v.x, v.y);
    if (this.stickDot) {
      this.stickDot.style.transform = `translate(${v.x * R * TOUCH_CFG.stickDotScale}px, ${v.y * R * TOUCH_CFG.stickDotScale}px)`;
    }
  }

  /** 合成键鼠与摇杆移动输入（每帧调用）。 */
  composeMove(): MoveInput {
    this.updateMoveFromKeys();
    if (this.stick.active) {
      const m = Math.hypot(this.stick.x, this.stick.y);
      if (m > 0) {
        return { moveX: this.stick.x / m, moveZ: -this.stick.y / m };
      }
    }
    return this.move;
  }
}

function THREE_clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}