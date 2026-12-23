/**
 * 对话框：sequence 模式逐条播放，options 模式展示选项。
 * 全部由数据驱动（DialogData），完成时回调 onComplete。
 */
import type { DialogData, DialogOption } from '../data/npc';

export class DialogController {
  private root: HTMLElement;
  private speaker = root_query('#dialog-speaker');
  private text = root_query('#dialog-text');
  private options = root_query('#dialog-options');
  private nextHint = root_query('#dialog-next');
  private privateData: DialogData | null = null;
  private lineIdx = 0;
  private onDone: ((matched?: boolean) => void) | null = null;
  /** options 模式：已选择、正在展示回复文案（等 E / 点击关闭） */
  private awaitingDismiss = false;
  private chosenMatch: boolean | undefined;

  constructor(root: HTMLElement, private onBeforeOpen?: () => void) {
    this.root = root;
    this.root.addEventListener('click', (e) => {
      if ((e.target as HTMLElement).closest('button')) return;
      this.advance();
    });
  }

  /** 打开对话。onDone 在台词/选项全部结束后调用；options 模式传入是否匹配。 */
  open(data: DialogData, onDone?: (matched?: boolean) => void): void {
    // 由 main 注入：先收起账号面板，否则对话渲染在面板之下，玩家隔着模态盲按推进台词
    this.onBeforeOpen?.();
    this.privateData = data;
    this.onDone = onDone ?? null;
    this.lineIdx = 0;
    this.awaitingDismiss = false;
    this.chosenMatch = undefined;
    this.root.classList.remove('hidden');
    this.render();
  }

  close(): void {
    this.root.classList.add('hidden');
    this.options.classList.add('hidden');
    this.privateData = null;
    this.onDone = null;
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  /** E 键 / 点击推进（sequence 模式下一条；options 模式：未选择时忽略，已选择后关闭）。 */
  advance(): void {
    const data = this.privateData;
    if (!data) return;
    if (data.mode === 'sequence') {
      this.lineIdx++;
      if (this.lineIdx >= (data.lines?.length ?? 0)) {
        this.finish();
      } else {
        this.render();
      }
    } else if (this.awaitingDismiss) {
      // 选项已选、回复已展示：E / 点击关闭并回调
      this.finish(this.chosenMatch);
    }
  }

  /** options 模式：选择后展示回复文案，等 E / 点击关闭（不能立即关闭，否则玩家看不到回复）。 */
  choose(option: DialogOption): void {
    const data = this.privateData;
    if (!data || data.mode !== 'options' || this.awaitingDismiss) return;
    this.awaitingDismiss = true;
    this.chosenMatch = option.match;
    this.text.textContent = option.reply;
    this.options.classList.add('hidden');
    this.nextHint.textContent = 'E / 点击结束';
  }

  private finish(match?: boolean): void {
    const cb = this.onDone;
    this.close();
    if (cb) cb(match ?? true);
  }

  private render(): void {
    const data = this.privateData;
    if (!data) return;
    if (data.mode === 'sequence') {
      const line = data.lines?.[this.lineIdx];
      if (line) {
        this.speaker.textContent = line.speaker;
        this.text.textContent = line.text;
      }
      this.options.classList.add('hidden');
      this.nextHint.textContent = this.lineIdx === (data.lines?.length ?? 0) - 1
        ? 'E / 点击结束'
        : 'E / 点击继续';
    } else {
      this.speaker.textContent = data.prompt ?? '请选择';
      this.text.textContent = '';
      this.options.classList.remove('hidden');
      this.options.innerHTML = '';
      for (const opt of data.options ?? []) {
        const btn = document.createElement('button');
        btn.textContent = opt.label;
        btn.addEventListener('click', () => this.choose(opt));
        this.options.appendChild(btn);
      }
      this.nextHint.textContent = '';
    }
  }
}

function root_query(sel: string): HTMLElement {
  const e = document.querySelector(sel);
  if (!e) throw new Error(`UI 节点缺失: ${sel}`);
  return e as HTMLElement;
}