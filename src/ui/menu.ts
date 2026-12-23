/**
 * 主菜单控制器：场景入口、声音/画质开关、清空进度。
 */
import { questSummary } from '../data/quests';
import type { ProgressData } from '../core/persistence';

export interface MenuHooks {
  enterScene: (id: string) => void;
  onSoundToggle: (on: boolean) => void;
  onQualityToggle: (q: 'low' | 'high') => void;
  onClear: () => void;
  onAccount: () => void;
}

export class MenuController {
  private root: HTMLElement;
  private hooks: MenuHooks;

  constructor(root: HTMLElement, hooks: MenuHooks) {
    this.root = root;
    this.hooks = hooks;
  }

  bind(): void {
    for (const card of this.root.querySelectorAll<HTMLElement>('.scene-card')) {
      card.addEventListener('click', () => this.hooks.enterScene(card.dataset.scene ?? ''));
    }
    const btnSound = this.root.querySelector<HTMLButtonElement>('#btn-sound');
    btnSound?.addEventListener('click', () => {
      const on = btnSound.textContent?.includes('开') ?? true;
      this.hooks.onSoundToggle(!on);
      btnSound.textContent = !on ? '声音：开' : '声音：关';
    });
    const btnQuality = this.root.querySelector<HTMLButtonElement>('#btn-quality');
    btnQuality?.addEventListener('click', () => {
      const low = btnQuality.textContent?.includes('低');
      const next = low ? 'high' : 'low';
      this.hooks.onQualityToggle(next);
      btnQuality.textContent = next === 'low' ? '画质：低' : '画质：高';
    });
    const btnClear = this.root.querySelector<HTMLButtonElement>('#btn-clear');
    btnClear?.addEventListener('click', () => {
      if (window.confirm('确定清空全部场景进度吗？此操作不可恢复。')) {
        this.hooks.onClear();
      }
    });
    const btnAccount = this.root.querySelector<HTMLButtonElement>('#btn-account');
    btnAccount?.addEventListener('click', () => this.hooks.onAccount());
  }

  syncState(p: ProgressData, session?: { user: { username: string } } | null): void {
    const btnSound = this.root.querySelector<HTMLButtonElement>('#btn-sound');
    if (btnSound) btnSound.textContent = p.soundOn ? '声音：开' : '声音：关';
    const btnQuality = this.root.querySelector<HTMLButtonElement>('#btn-quality');
    if (btnQuality) btnQuality.textContent = p.quality === 'low' ? '画质：低' : '画质：高';
    const btnAccount = this.root.querySelector<HTMLButtonElement>('#btn-account');
    if (btnAccount) btnAccount.textContent = session ? `账号：${session.user.username}` : '登录 / 注册';
    // 总进度印记：完成度 + 各任务线状态（DOM API + textContent，任务文案不构成注入面）
    const box = this.root.querySelector<HTMLElement>('#progress-summary');
    if (box) {
      const s = questSummary(p);
      box.textContent = '';
      const total = document.createElement('div');
      total.className = 'ps-total';
      total.textContent = `总印记 ${s.done}/${s.total}`;
      box.appendChild(total);
      for (const l of s.lines) {
        const line = document.createElement('div');
        line.className = `ps-line${l.done ? ' done' : ''}`;
        line.textContent = `${l.done ? '✔' : '▸'} ${l.title}`;
        if (l.hint) {
          const hint = document.createElement('span');
          hint.className = 'ps-hint';
          hint.textContent = l.hint;
          line.appendChild(hint);
        }
        box.appendChild(line);
      }
    }
  }
}