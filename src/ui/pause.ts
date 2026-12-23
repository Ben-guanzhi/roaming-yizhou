/**
 * 暂停菜单（ Esc 触发）：继续漫游 / 任务 / 声音 / 画质 / 返回主菜单。
 */
import type { ProgressData } from '../core/persistence';

export interface PauseHooks {
  onResume: () => void;
  onQuest: () => void;
  onToggleSound: () => void;
  onToggleQuality: () => void;
  onBackToMenu: () => void;
}

export class PauseController {
  private root: HTMLElement;
  private hooks: PauseHooks;
  private soundBtn = document.querySelector<HTMLButtonElement>('#btn-sound2')!;
  private qualityBtn = document.querySelector<HTMLButtonElement>('#btn-quality2')!;

  constructor(hooks: PauseHooks) {
    this.root = document.querySelector('#pause-panel')!;
    this.hooks = hooks;
    this.root.querySelector('#btn-resume')?.addEventListener('click', () => this.hooks.onResume());
    this.root.querySelector('#btn-quest')?.addEventListener('click', () => this.hooks.onQuest());
    this.root.querySelector('#btn-sound2')?.addEventListener('click', () => this.hooks.onToggleSound());
    this.root.querySelector('#btn-quality2')?.addEventListener('click', () => this.hooks.onToggleQuality());
    this.root.querySelector('#btn-back')?.addEventListener('click', () => this.hooks.onBackToMenu());
    this.root.addEventListener('click', (e) => {
      // 只有点到遮罩背景（根节点本身）才关闭；卡片内部（.card/.row 也是 DIV）不关
      if (e.target === this.root) this.hooks.onResume();
    });
  }

  open(progress: ProgressData): void {
    this.soundBtn.textContent = progress.soundOn ? '声音：开' : '声音：关';
    this.qualityBtn.textContent = progress.quality === 'low' ? '画质：低' : '画质：高';
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

}

/** 拍照模式：隐藏全部 UI，自由观察。 */
export class PhotoMode {
  private hint = document.querySelector<HTMLElement>('#photo-hint')!;
  /** 进入拍照前各 UI 元素的显示状态；退出时逐项恢复（原本隐藏的面板不得被显示）。 */
  private hidden: Array<{ el: HTMLElement; wasHidden: boolean }> = [];
  private active = false;

  constructor(
    private uiClasses: string[],
    private onToggle: (on: boolean) => void,
  ) {
    document.addEventListener('click', (e) => {
      if (!this.active) return;
      const target = e.target as HTMLElement | null;
      if (target && typeof target.closest === 'function' && target.closest('#photo-hint')) return;
      this.set(false);
    });
  }

  set(on: boolean): void {
    // 幂等：重复 set(true) 不得覆盖已记录的进入前状态
    if (on === this.active) return;
    this.active = on;
    if (on) {
      this.hidden = this.uiClasses
        .map((c) => document.querySelector<HTMLElement>(`#${c}`))
        .filter((e): e is HTMLElement => !!e)
        .map((el) => ({ el, wasHidden: el.classList.contains('hidden') }));
      for (const h of this.hidden) h.el.classList.add('hidden');
      this.hint.classList.remove('hidden');
    } else {
      for (const h of this.hidden) {
        if (h.wasHidden) h.el.classList.add('hidden');
        else h.el.classList.remove('hidden');
      }
      this.hidden = [];
      this.hint.classList.add('hidden');
    }
    this.onToggle(on);
  }

  toggle(): void {
    this.set(!this.active);
  }

  get isActive(): boolean {
    return this.active;
  }
}

