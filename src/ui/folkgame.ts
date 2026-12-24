/**
 * 民俗小游戏 UI 覆盖层：三款游戏共用一个覆盖层与一套输入映射。
 * 判定全部委托 interactions/folkgame.ts 的纯函数；本类只管表现与输入。
 * 桌面：空格投球 / A S D F 敲拍 / 1-4 织色线；移动端：按钮行（hit target ≥ 44px）。
 */
import { judgeTossHit, judgeRhythm, judgeMemory, generatePattern } from '../interactions/folkgame';
import { TOSS_CFG, RHYTHM_CFG, MEMORY_CFG, THREAD_COLORS } from '../data/folkgame';

export interface FolkAudio {
  interact(): void;
  collect(): void;
}


/** 键盘事件 → 节奏键（仅当落在配置序列中；大小写不敏感）。 */
export function rhythmKeyOf(key: string, sequence: readonly string[]): string | null {
  const k = key.toUpperCase();
  return sequence.includes(k) ? k : null;
}

/** 键盘事件 → 色线序号（'1'..'N'，N = colors）。 */
export function memoryColorOf(key: string, colors: number): number | null {
  if (key.length !== 1) return null;
  const idx = key.charCodeAt(0) - '1'.charCodeAt(0);
  return idx >= 0 && idx < colors ? idx : null;
}

export class FolkGameUI {
  private overlay: HTMLElement;
  private lane: HTMLElement;
  private status: HTMLElement;
  private btnRow: HTMLElement;
  isActive = false;
  private onDone: ((won: boolean) => void) | null = null;
  private kind: 'toss' | 'rhythm' | 'memory' | null = null;

  constructor(private audio: FolkAudio) {
    this.overlay = document.createElement('div');
    this.overlay.className = 'folkgame hidden';
    this.overlay.innerHTML = `
      <div class="fg-card">
        <h2 id="fg-title"></h2>
        <div class="fg-lane" id="fg-lane"></div>
        <div class="fg-status" id="fg-status"></div>
        <div class="fg-btns" id="fg-btns"></div>
      </div>`;
    this.lane = this.overlay.querySelector('#fg-lane') as HTMLElement;
    // 状态行与按钮行必须在 overlay 内（之前用 createElement 新建了游离节点，从未挂载）
    this.status = this.overlay.querySelector('#fg-status') as HTMLElement;
    this.btnRow = this.overlay.querySelector('#fg-btns') as HTMLElement;
    document.querySelector('#ui-root')?.appendChild(this.overlay);
    document.addEventListener('keydown', this.onKey);
  }

  open(kind: 'toss' | 'rhythm' | 'memory', onDone: (won: boolean) => void): void {
    this.kind = kind;
    this.onDone = onDone;
    this.isActive = true;
    this.overlay.classList.remove('hidden');
    const title = this.overlay.querySelector('#fg-title') as HTMLElement;
    title.textContent =
      kind === 'toss' ? '绣球架 · 接住三球'
        : kind === 'rhythm' ? '扁担架 · 跟着鼓点敲四声'
          : '织锦架 · 记住纹样织上去';
    this.status.className = 'fg-status';
    this.status.textContent =
      kind === 'toss' ? '球架已支起，空格 / 点按钮投球'
        : kind === 'rhythm' ? '按 A S D F 顺序敲（移动端用按钮）'
          : '看清纹样亮起，再按色线织回去（三轮，难度递增）';
    this.btnRow.innerHTML = '';
    this.clearMemoryTimers();
    if (kind === 'toss') this.setupToss();
    else if (kind === 'rhythm') this.setupRhythm();
    else this.setupMemory();
  }

  close(): void {
    this.isActive = false;
    this.kind = null;
    this.onDone = null;
    this.clearMemoryTimers();
    this.overlay.classList.add('hidden');
    this.stopLoop();
  }

  // ---- 抛绣球 ----
  private basketX = 0;
  private dropX = 0;
  private tossHits = 0;
  private dropsUsed = 0;
  private tossDone = false;
  private loopId: number | null = null;

  private setupToss(): void {
    this.lane.innerHTML = '<div class="fg-marker"></div><div class="fg-basket"></div><div class="fg-ball hidden"></div>';
    const btn = document.createElement('button');
    btn.className = 'primary fg-big';
    btn.textContent = '投球';
    btn.addEventListener('click', () => this.dropBall());
    this.btnRow.appendChild(btn);
    this.dropX = (Math.random() - 0.5) * 5;
    this.basketX = 0;
    this.tossHits = 0;
    this.dropsUsed = 0;
    this.tossDone = false;
    this.startLoop();
  }

  private startLoop = (): void => {
    this.stopLoop();
    const tick = () => {
      if (!this.isActive || this.kind !== 'toss') return;
      this.basketX = Math.sin(performance.now() / 520) * 3;
      const basket = this.lane.querySelector('.fg-basket') as HTMLElement;
      const marker = this.lane.querySelector('.fg-marker') as HTMLElement;
      if (basket) basket.style.left = `${((this.basketX + 5) / 10) * 100}%`;
      if (marker) marker.style.left = `${((this.dropX + 5) / 10) * 100}%`;
      this.loopId = requestAnimationFrame(tick);
    };
    this.loopId = requestAnimationFrame(tick);
  };

  private stopLoop(): void {
    if (this.loopId !== null) cancelAnimationFrame(this.loopId);
    this.loopId = null;
  }

  private dropBall(): void {
    if (!this.isActive || this.kind !== 'toss' || this.tossDone) return;
    const ball = this.lane.querySelector('.fg-ball') as HTMLElement;
    if (ball) {
      ball.classList.remove('hidden');
      ball.style.left = `${((this.dropX + 5) / 10) * 100}%`;
      setTimeout(() => ball.classList.add('hidden'), 260);
    }
    this.audio.interact();
    const hit = judgeTossHit({ dropX: this.dropX, basketX: this.basketX }, TOSS_CFG);
    if (hit) {
      this.tossHits++;
      if (this.tossHits >= TOSS_CFG.targetHits) {
        this.tossDone = true;
        this.audio.collect();
        this.finish(true);
        return;
      }
    }
    this.dropsUsed++;
    this.status.textContent = `接到 ${this.tossHits} / ${TOSS_CFG.targetHits} 球（共 ${TOSS_CFG.targetHits + 5} 球机会）`;
    if (this.dropsUsed >= TOSS_CFG.targetHits + 5) {
      this.finish(false);
      return;
    }
    this.dropX = (Math.random() - 0.5) * 5;
  }

  // ---- 打扁担 ----
  private rhythmInputs: Array<{ key: string; t: number }> = [];
  private rhythmTries = 0;

  private setupRhythm(): void {
    this.lane.innerHTML = `<div class="fg-seq">${RHYTHM_CFG.sequence.map((k) => `<span class="fg-key" data-k="${k}">${k}</span>`).join('')}</div>`;
    // 按钮集合由配置驱动（与键盘判定共用同一数据表，避免硬编码脱节）
    const keys = Array.from(new Set(RHYTHM_CFG.sequence));
    for (const k of keys) {
      const btn = document.createElement('button');
      btn.className = 'fg-big';
      btn.textContent = k;
      btn.addEventListener('click', () => this.rhythmHit(k));
      this.btnRow.appendChild(btn);
    }
    this.rhythmInputs = [];
    this.rhythmTries = 0;
  }

  private rhythmHit(key: string): void {
    if (!this.isActive || this.kind !== 'rhythm') return;
    this.rhythmInputs.push({ key, t: performance.now() });
    const res = judgeRhythm(this.rhythmInputs, RHYTHM_CFG);
    if (res.done) {
      this.audio.collect();
      this.finish(true);
      return;
    }
    if (res.failed) {
      this.rhythmTries++;
      this.rhythmInputs = [];
      if (this.rhythmTries >= 3) {
        this.finish(false);
        return;
      }
      this.status.textContent = `拍错了！还剩 ${3 - this.rhythmTries} 次机会`;
    } else {
      this.status.textContent = `敲对 ${res.correct} / ${RHYTHM_CFG.sequence.length} 拍`;
      this.audio.interact();
    }
  }

  // ---- 织锦（图案记忆） ----
  private memoryRound = 0;
  private memoryPattern: number[] = [];
  private memoryInputs: number[] = [];
  private memoryWeave = 0;
  private memoryDiamonds: HTMLElement[] = [];
  private memoryPhase: 'show' | 'input' | 'transition' = 'show';
  private memoryFails = 0;
  private memoryTimers: number[] = [];

  private clearMemoryTimers(): void {
    for (const t of this.memoryTimers) clearTimeout(t);
    this.memoryTimers = [];
  }

  private setupMemory(): void {
    // 织机纹样带在 startMemoryRound 里按当轮纹样构建；这里只备四色线按钮
    this.lane.innerHTML = '';
    for (let i = 0; i < MEMORY_CFG.colors; i++) {
      const btn = document.createElement('button');
      btn.className = 'fg-big fg-thread-btn';
      btn.style.background = THREAD_COLORS[i];
      btn.textContent = `线${i + 1}`;
      btn.addEventListener('click', () => this.memoryInput(i));
      this.btnRow.appendChild(btn);
    }
    this.memoryRound = 0;
    this.memoryFails = 0;
    this.startMemoryRound();
  }

  /** 展示本轮纹样（菱形织格依序点亮），结束后进入复述阶段。 */
  private startMemoryRound(): void {
    this.clearMemoryTimers();
    this.memoryPattern = generatePattern(MEMORY_CFG.rounds[this.memoryRound], MEMORY_CFG.colors);
    this.memoryInputs = [];
    this.memoryWeave = 0;
    this.memoryPhase = 'show';
    this.status.textContent = `第 ${this.memoryRound + 1} 轮 · 记住纹样（${this.memoryPattern.length} 格）`;
    // 织机纹样带：一排菱形织格
    const loom = document.createElement('div');
    loom.className = 'fg-loom';
    this.memoryDiamonds = this.memoryPattern.map((c) => {
      const d = document.createElement('div');
      d.className = 'fg-diamond';
      d.style.setProperty('--c', THREAD_COLORS[c]);
      loom.appendChild(d);
      return d;
    });
    this.lane.innerHTML = '';
    this.lane.appendChild(loom);
    this.memoryPattern.forEach((_color, i) => {
      const t = window.setTimeout(() => {
        if (!this.isActive || this.kind !== 'memory') return;
        this.memoryDiamonds[i]?.classList.add('lit');
        window.setTimeout(() => this.memoryDiamonds[i]?.classList.remove('lit'), 420);
      }, 700 + i * 620);
      this.memoryTimers.push(t);
    });
    const t = window.setTimeout(() => {
      if (!this.isActive || this.kind !== 'memory') return;
      this.memoryPhase = 'input';
      this.status.textContent = `第 ${this.memoryRound + 1} 轮 · 按色线织回去（${MEMORY_CFG.colors} 条线）`;
    }, 700 + this.memoryPattern.length * 620 + 300);
    this.memoryTimers.push(t);
  }

  private memoryInput(color: number): void {
    if (!this.isActive || this.kind !== 'memory' || this.memoryPhase !== 'input') return;
    this.memoryInputs.push(color);
    this.audio.interact();
    const res = judgeMemory(this.memoryInputs, this.memoryPattern);
    if (res.done) {
      if (this.memoryRound >= MEMORY_CFG.rounds.length - 1) {
        this.audio.collect();
        this.finish(true);
      } else {
        this.memoryPhase = 'transition';
        this.memoryInputs = [];
        this.memoryRound++;
        this.status.textContent = `第 ${this.memoryRound} 轮织好！下一轮纹样更长。`;
        const t = window.setTimeout(() => this.startMemoryRound(), 900);
        this.memoryTimers.push(t);
      }
      return;
    }
    if (res.failed) {
      this.memoryFails++;
      this.memoryPhase = 'transition';
      this.memoryInputs = [];
      // 织错：整排菱格闪红提示，随后重看本轮纹样
      this.memoryDiamonds.forEach((d) => d.classList.add('wrong'));
      const t = window.setTimeout(() => {
        this.memoryDiamonds.forEach((d) => d.classList.remove('wrong'));
      }, 500);
      this.memoryTimers.push(t);
      if (this.memoryFails >= 3) {
        this.finish(false);
        return;
      }
      this.status.textContent = `纹样错了，重看一遍（还剩 ${3 - this.memoryFails} 次机会）`;
      const t2 = window.setTimeout(() => this.startMemoryRound(), 1000);
      this.memoryTimers.push(t2);
      return;
    }
    // 织对：当前菱格填入色线
    const d = this.memoryDiamonds[this.memoryWeave];
    if (d) {
      d.style.setProperty('--c', THREAD_COLORS[color]);
      d.classList.add('woven');
    }
    this.memoryWeave++;
    this.status.textContent = `第 ${this.memoryRound + 1} 轮 · 织对 ${res.correct} / ${this.memoryPattern.length} 格`;
  }

  private finish(won: boolean): void {
    this.stopLoop();
    const cb = this.onDone;
    this.close();
    cb?.(won);
  }

  private onKey = (e: KeyboardEvent): void => {
    if (!this.isActive || e.repeat) return; // OS 长按重复不得连投/连击
    if (this.kind === 'toss' && (e.code === 'Space' || e.key === ' ')) {
      e.preventDefault();
      this.dropBall();
    } else if (this.kind === 'rhythm') {
      const k = rhythmKeyOf(e.key, RHYTHM_CFG.sequence);
      if (k) this.rhythmHit(k);
    } else if (this.kind === 'memory') {
      const idx = memoryColorOf(e.key, MEMORY_CFG.colors);
      if (idx !== null) this.memoryInput(idx);
    }
  };
}