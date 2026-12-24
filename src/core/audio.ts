/**
 * 共享 AudioContext（AudioFX 与 AmbientMusic 复用同一实例，避免多上下文开销）。
 * 首次用户交互后由 unlock/ensureCtx 创建并 resume（浏览器自动播放策略）。
 */
let sharedCtx: AudioContext | null = null;
function sharedAudioCtx(): AudioContext | null {
  if (!sharedCtx) {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return null;
    sharedCtx = new AC();
  }
  if (sharedCtx.state === 'suspended') void sharedCtx.resume();
  return sharedCtx;
}

/**
 * WebAudio 合成音效：无外部音频文件，全部由振荡器实时合成，
 * 避免版权问题（需求：不使用受保护的音乐）。
 * 音效类型可扩展，统一由进度里的 soundOn 控制。
 */
export class AudioFX {
  private enabled = true;

  setEnabled(on: boolean): void {
    this.enabled = on;
  }

  get isEnabled(): boolean {
    return this.enabled;
  }

  /** 首次用户交互后解锁 AudioContext（浏览器自动播放策略）。 */
  unlock(): void {
    this.ensureCtx();
  }

  private ensureCtx(): AudioContext | null {
    if (!this.enabled) return null;
    return sharedAudioCtx();
  }

  /** 单音：type 波形、freq 频率、dur 秒、延迟秒、增益。 */
  private tone(type: OscillatorType, freq: number, dur: number, delay = 0, gain = 0.08): void {
    const ctx = this.ensureCtx();
    if (!ctx) return;
    const t0 = ctx.currentTime + delay;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(ctx.destination);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  /** 交互提示音（靠近交互点）。 */
  interact(): void {
    this.tone('triangle', 660, 0.12, 0, 0.05);
  }

  /** 收集 / 完成任务上升音。 */
  collect(): void {
    this.tone('triangle', 523, 0.1, 0, 0.06);
    this.tone('triangle', 659, 0.1, 0.09, 0.06);
    this.tone('triangle', 784, 0.18, 0.18, 0.06);
  }

  /** 彩调锣鼓点：三声低鼓 + 一声锣。 */
  luandrum(): void {
    const beat = (delay: number, freq: number, dur: number, g: number) => this.tone('square', freq, dur, delay, g);
    beat(0, 150, 0.18, 0.1);
    beat(0.22, 150, 0.18, 0.09);
    beat(0.44, 110, 0.3, 0.11);
    this.tone('sawtooth', 880, 0.35, 0.5, 0.04);
  }

  /** 完成任务的主题旋律（原创五声音阶短句）。 */
  questDone(): void {
    const seq = [523, 587, 659, 784, 880];
    seq.forEach((f, i) => this.tone('triangle', f, 0.16, i * 0.11, 0.06));
  }

  /** 对歌应答提示。 */
  songMatch(): void {
    this.tone('sine', 784, 0.14, 0, 0.06);
    this.tone('sine', 988, 0.2, 0.12, 0.06);
  }
}

/**
 * 场景环境音乐：WebAudio 实时合成的背景氛围（零外部音频文件）。
 * 五个场景各一套音色：四牌楼=街市鼓点与锣，怀远=水岸拨弦，下枧河=河谷山歌与流水，
 * 歌圩集市=节庆大鼓与锣，龙胜梯田=舒缓五声拨弦。
 * 音量与音效分离（master gain 很小），可被 soundOn 整体开关。
 */
export type AmbientProfile = 'sipailou' | 'huaiyuan' | 'xiajian' | 'market' | 'longji';

const PENTATONIC = [523, 587, 659, 784, 880]; // C D E G A 五声
const PENTATONIC_LOW = [392, 440, 523, 587, 659];

export class AmbientMusic {
  private master: GainNode | null = null;
  private drone: { osc: OscillatorNode; gain: GainNode } | null = null;
  private noise: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  private timer: number | null = null;
  private nextTime = 0;
  private step = 0;
  private profile: AmbientProfile | null = null;
  private noiseBuf: AudioBuffer | null = null;
  enabled = true;

  setEnabled(on: boolean): void {
    this.enabled = on;
    if (!on) this.hardStop();
    else if (this.profile) this.ensureRunning();
  }

  start(profile: AmbientProfile): void {
    this.profile = profile;
    if (this.enabled) this.ensureRunning();
  }

  stop(): void {
    this.profile = null;
    this.hardStop();
  }

  private ensureCtx(): AudioContext | null {
    if (!this.enabled) return null;
    const ctx = sharedAudioCtx();
    if (!ctx) return null;
    if (!this.master) {
      this.master = ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(ctx.destination);
      // 1 秒白噪声缓冲（流水底噪复用）
      const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this.noiseBuf = buf;
    }
    return ctx;
  }

  private ensureRunning(): void {
    const ctx = this.ensureCtx();
    if (!ctx || !this.master || !this.profile) return;
    if (this.timer !== null) return; // 已在运行
    // 低频持续音（场景底色）
    if (!this.drone) {
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.value = this.profile === 'sipailou' ? 65 : this.profile === 'huaiyuan' ? 98 : this.profile === 'market' ? 73 : this.profile === 'longji' ? 88 : 82;
      g.gain.value = 0.012;
      osc.connect(g);
      g.connect(this.master);
      osc.start();
      this.drone = { osc, gain: g };
    }
    // 水岸/河谷：流水底噪（低通白噪声循环）
    if ((this.profile === 'huaiyuan' || this.profile === 'xiajian' || this.profile === 'market') && !this.noise && this.noiseBuf) {
      const src = ctx.createBufferSource();
      src.buffer = this.noiseBuf;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      // 集市人群嗡鸣：比流水略亮一点的底噪
      filter.frequency.value = this.profile === 'market' ? 620 : 420;
      const g = ctx.createGain();
      g.gain.value = 0.016;
      src.connect(filter);
      filter.connect(g);
      g.connect(this.master);
      src.start();
      this.noise = { src, gain: g };
    }
    this.nextTime = ctx.currentTime + 0.1;
    this.timer = window.setInterval(() => this.schedule(), 240);
  }

  private schedule(): void {
    const ctx = sharedAudioCtx();
    if (!ctx || !this.master || !this.profile) return;
    if (ctx.state !== 'running') return; // 未解锁前不排音
    const lookahead = 0.7;
    while (this.nextTime < ctx.currentTime + lookahead) {
      this.playStep(this.profile, this.nextTime);
      const gap = this.profile === 'sipailou' ? 0.55 : this.profile === 'huaiyuan' ? 0.72 : this.profile === 'market' ? 0.4 : this.profile === 'longji' ? 0.62 : 0.46;
      this.nextTime += gap;
      this.step++;
    }
  }

  /** 单步：五个场景各一套合成节奏（五声音阶随机/循环，避免版权旋律）。 */
  private playStep(profile: AmbientProfile, t: number): void {
    const ctx = sharedAudioCtx()!;
    const master = this.master!;
    const note = (type: OscillatorType, freq: number, dur: number, gain: number, delay = 0, dest?: AudioNode) => {
      const t0 = t + delay;
      const osc = ctx.createOscillator();
      const g = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, t0);
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(gain, t0 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      osc.connect(g);
      g.connect(dest ?? master);
      osc.start(t0);
      osc.stop(t0 + dur + 0.05);
    };
    if (profile === 'sipailou') {
      // 街市：低鼓脉冲 + 每 8 步一记锣
      if (this.step % 2 === 0) note('sine', 95 + (this.step % 4) * 12, 0.16, 0.05);
      if (this.step % 8 === 5) note('sine', 196, 1.6, 0.028); // 锣（长衰减）
    } else if (profile === 'huaiyuan') {
      // 水岸：稀疏拨弦（三角波五声）
      if (this.step % 3 !== 1 || Math.random() < 0.3) {
        const f = PENTATONIC_LOW[Math.floor(Math.random() * PENTATONIC_LOW.length)];
        note('triangle', f, 0.6, 0.022);
      }
    } else if (profile === 'xiajian') {
      // 河谷：山歌式上下行短句 + 偶发鸟鸣
      const f = PENTATONIC[(this.step + Math.floor(this.step / 5)) % PENTATONIC.length];
      note('triangle', f, 0.4, 0.02);
      if (this.step % 7 === 3) {
        const b = 1300 + Math.random() * 500;
        note('sine', b, 0.09, 0.012);
        note('sine', b * 1.25, 0.09, 0.01, 0.11);
      }
    } else if (profile === 'longji') {
      // 龙胜梯田：舒缓五声拨弦（高低交替）+ 偶发远山回响泛音（区别于集市的节庆鼓点）
      const f = PENTATONIC_LOW[(this.step + Math.floor(this.step / 3)) % PENTATONIC_LOW.length];
      note('triangle', f, 0.55, 0.018);
      if (this.step % 6 === 2) note('sine', PENTATONIC[this.step % PENTATONIC.length], 0.9, 0.008, 0.24);
    } else {
      // 歌圩集市：节庆大鼓脉冲 + 每 8 步一记锣 + 间歇唢呐式单音（泛化表达，待文化顾问审核）
      if (this.step % 2 === 0) note('sine', 120 + (this.step % 4) * 14, 0.2, 0.06);
      if (this.step % 8 === 6) note('sine', 220, 1.4, 0.03);
      if (this.step % 16 === 9) note('square', 880, 0.3, 0.014);
    }
  }

  private hardStop(): void {
    if (this.timer !== null) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (this.drone) {
      try { this.drone.osc.stop(); } catch { /* 已停 */ }
      this.drone = null;
    }
    if (this.noise) {
      try { this.noise.src.stop(); } catch { /* 已停 */ }
      this.noise = null;
    }
  }
}