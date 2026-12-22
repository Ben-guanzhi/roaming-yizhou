/**
 * 任务进度面板：列出全部活动任务线（多线并行）与完成状态。
 */
import type { QuestDef } from '../interactions/quests';
import type { ProgressData } from '../core/persistence';

export class QuestPanelController {
  private root: HTMLElement;
  private list = document.querySelector<HTMLElement>('#quest-list')!;

  constructor() {
    this.root = document.querySelector('#quest-panel')!;
    this.root.querySelector('#quest-close')?.addEventListener('click', () => this.hide());
  }

  /** ordered：总装给定的活动任务线顺序（当前场景任务优先）。 */
  open(ordered: QuestDef[], progress: ProgressData): void {
    this.list.innerHTML = '';
    if (!ordered.length) {
      const li = document.createElement('li');
      li.textContent = '所有任务线都已完成，宜州的一天圆满。';
      this.list.appendChild(li);
    }
    for (const quest of ordered) {
      const done = progress.quests[quest.id] === true;
      const idx = progress.questSteps[quest.id] ?? 0;
      const li = document.createElement('li');
      if (done) {
        li.className = 'done';
        li.textContent = `✔ ${quest.title} — ${quest.reward}`;
      } else {
        const stepsText = quest.steps
          .map((_, i) => (i < idx ? '·' : i === idx ? '▸' : '○'))
          .join('');
        li.textContent = quest.title;
        const step = document.createElement('span');
        step.className = 'step';
        step.textContent = `${stepsText} ${quest.steps[idx]?.hint ?? ''}`;
        li.appendChild(step);
        li.title = quest.steps.map((s, i) => `${i + 1}. ${s.hint}`).join('\n');
      }
      this.list.appendChild(li);
    }
    this.root.classList.remove('hidden');
  }

  hide(): void {
    this.root.classList.add('hidden');
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }
}