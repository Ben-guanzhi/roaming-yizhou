/**
 * UI 注册表：各 UI 模块统一从这里取引用与开关。
 * 场景切换 / 菜单切换时由 main 统一调用 show/hide。
 */
export class UIRegistry {
  menu!: HTMLElement;
  loading!: HTMLElement;
  hud!: HTMLElement;
  dialog!: HTMLElement;
  questPanel!: HTMLElement;
  pausePanel!: HTMLElement;
  joystick!: HTMLElement;
  photoHint!: HTMLElement;

  constructor() {
    this.menu = el('menu');
    this.loading = el('loading-overlay');
    this.hud = el('hud');
    this.dialog = el('dialog-overlay');
    this.questPanel = el('quest-panel');
    this.pausePanel = el('pause-panel');
    this.joystick = el('joystick');
    this.photoHint = el('photo-hint');
  }

  showLoading(text: string): void {
    this.loading.classList.remove('hidden');
    const p = this.loading.querySelector('p');
    if (p) p.textContent = text;
  }

  hideLoading(): void {
    this.loading.classList.add('hidden');
  }

  showMenu(): void {
    this.menu.classList.remove('hidden');
  }

  hideMenu(): void {
    this.menu.classList.add('hidden');
  }

  resize(): void {
    /* 首版 UI 全部基于视口单位，无需手动 resize */
  }
}

function el(id: string): HTMLElement {
  const e = document.getElementById(id);
  if (!e) throw new Error(`UI 节点缺失: #${id}`);
  return e;
}