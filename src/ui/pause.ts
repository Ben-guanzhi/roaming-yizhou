/**
 * 暂停菜单（ Esc 触发）：继续漫游 / 任务 / 声音 / 画质 / 返回主菜单。
 */
import type { ProgressData } from '../core/persistence';
import type { DialogController } from './dialog';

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
      if ((e.target as HTMLElement).tagName === 'DIV') this.hooks.onResume();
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

  /** 打开任务面板前先收起自己。 */
  yieldToQuest(): void {
    this.close();
  }
}

/** 拍照模式：隐藏全部 UI，自由观察。 */
export class PhotoMode {
  private hint = document.querySelector<HTMLElement>('#photo-hint')!;
  private hidden: Array<HTMLElement> = [];
  private active = false;

  constructor(
    private uiClasses: string[],
    private onToggle: (on: boolean) => void,
  ) {
    document.addEventListener('click', (e) => {
      if (!this.active) return;
      if ((e.target as HTMLElement).closest('.photo-hint')) return;
      this.set(false);
    });
  }

  set(on: boolean): void {
    this.active = on;
    if (on) {
      this.hidden = this.uiClasses
        .map((c) => document.querySelector<HTMLElement>(`#${c}`))
        .filter((e): e is HTMLElement => !!e);
      for (const e of this.hidden) e.classList.add('hidden');
      this.hint.classList.remove('hidden');
    } else {
      for (const e of this.hidden) e.classList.remove('hidden');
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

/** 暂停期间冻结玩家输入（返回布尔由 main 用于跳过 update）。 */
export function isPauseBlocking(pause: PauseController, dialog: DialogController): boolean {
  return pause.isOpen || dialog.isOpen;
}