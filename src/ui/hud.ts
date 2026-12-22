/**
 * HUD：交互提示（靠近交互点浮现）、任务目标常驻显示、交互按钮（移动端）。
 */
import type { QuestDef } from '../interactions/quests';

/** 一条活动任务线的 HUD 视图（多线并行时按序展示）。 */
export interface QuestLineView {
  quest: QuestDef;
  /** 当前步提示（跨场景步不在本场景时由总装附加去向） */
  hint: string | null;
  done: boolean;
}

export class HudController {
  private root: HTMLElement;
  private prompt = document.querySelector<HTMLElement>('#interact-prompt')!;
  private promptLabel = document.querySelector<HTMLElement>('#interact-label')!;
  private interactBtn = document.querySelector<HTMLButtonElement>('#interact-btn')!;
  private questHud = document.querySelector<HTMLElement>('#quest-hud')!;
  private onInteract: () => void;
  /** 活动任务线（缓存在此：setQuestLines 每帧被调，与瞬时提示共存不互相覆盖） */
  private lines: QuestLineView[] = [];
  /** 瞬时提示（打卡/奖励/靠岸/小游戏失败），5 秒后自动消失 */
  private toast: string | null = null;
  private toastTimer: number | null = null;
  /** 脏检查缓存：上次渲染的内容签名（null = 从未渲染，首帧必渲染） */
  private lastKey: string | null = null;
  /** 上次交互提示 label（避免重复写 DOM） */
  private lastTarget: string | null = null;

  constructor(onInteract: () => void) {
    this.root = document.querySelector('#hud')!;
    this.onInteract = onInteract;
    this.interactBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.onInteract();
    });
  }

  show(): void {
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
    this.prompt.classList.add('hidden');
    this.interactBtn.style.display = 'none';
  }

  /** 显示/隐藏交互提示。label 为空则隐藏。重复设置同一 label 不重复写 DOM。 */
  setInteractTarget(label: string | null): void {
    if (label === this.lastTarget) return;
    this.lastTarget = label;
    if (label) {
      this.promptLabel.textContent = label;
      this.prompt.classList.remove('hidden');
      this.interactBtn.style.display = 'block';
      this.interactBtn.textContent = 'E';
    } else {
      this.prompt.classList.add('hidden');
      this.interactBtn.style.display = 'none';
    }
  }

  /** 任务目标常驻显示（多线并行：传入全部活动任务线，全部完成则隐藏）。触屏窄屏只显示首条，其余折叠。 */
  setQuestLines(lines: QuestLineView[]): void {
    this.lines = lines;
    this.renderQuestHud();
  }

  showQuestDone(text: string): void {
    this.toast = text;
    if (this.toastTimer !== null) window.clearTimeout(this.toastTimer);
    this.toastTimer = window.setTimeout(() => {
      this.toast = null;
      this.toastTimer = null;
      this.renderQuestHud();
    }, 5000);
    this.renderQuestHud();
  }

  /** 统一渲染：瞬时提示（若有）+ 活动任务线 + 触屏折叠提示。内容签名无变化则跳过。 */
  private renderQuestHud(): void {
    const touch = document.body.classList.contains('touch');
    const shown = touch ? this.lines.slice(0, 1) : this.lines;
    const parts: string[] = [];
    if (this.toast) parts.push(`<div class="qtitle qdone">✔ ${this.toast}</div>`);
    for (const l of shown) {
      parts.push(`<div class="qline"><div class="qtitle">${l.quest.title}</div><div class="qstep">${l.hint ?? ''}</div></div>`);
    }
    if (touch && this.lines.length > shown.length) {
      parts.push(`<div class="qmore" title="任务面板查看全部">共 ${this.lines.length} 条任务线 · 打开任务面板查看</div>`);
    }
    const key = parts.join('|');
    if (key === this.lastKey) return;
    this.lastKey = key;
    if (parts.length === 0) {
      this.questHud.classList.add('hidden');
      return;
    }
    this.questHud.innerHTML = key;
    this.questHud.classList.remove('hidden');
  }
}