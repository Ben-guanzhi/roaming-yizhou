/**
 * 账号面板：登录 / 注册 / 账号信息（登出、同步、注销）。
 * 云存档行为由 main 注入（hooks），本面板只管表现与输入。
 *
 * 反馈统一走 run 的 onError：run 在 setBusy(false) 重绘之后才回调，
 * 所以错误/提示文本写入此时不会被 busy 重绘的 innerHTML 覆盖。
 */
import type { CloudUser } from '../core/cloud';

export interface AccountHooks {
  onLogin(username: string, password: string, mode: 'login' | 'register'): Promise<string | null>;
  onLogout(): Promise<void>;
  /** 注销账号；需用户输入密码再认证（服务端强制校验）。 */
  onDelete(password: string): Promise<void>;
  onSync(): Promise<string>;
}

export class AccountPanel {
  private root: HTMLElement;
  private body: HTMLElement;
  private user: CloudUser | null = null;
  private busy = false;
  private hooks: AccountHooks;

  constructor(hooks: AccountHooks) {
    this.hooks = hooks;
    this.root = document.querySelector('#account-panel')!;
    this.body = document.querySelector('#account-body')!;
    document.querySelector('#account-close')?.addEventListener('click', () => this.close());
    this.render();
  }

  get isOpen(): boolean {
    return !this.root.classList.contains('hidden');
  }

  open(user: CloudUser | null): void {
    this.user = user;
    this.render();
    this.root.classList.remove('hidden');
  }

  close(): void {
    this.root.classList.add('hidden');
  }

  private setBusy(b: boolean): void {
    this.busy = b;
    this.render();
  }

  private async run<T>(fn: () => Promise<T>, onError?: (e: unknown) => void): Promise<void> {
    if (this.busy) return;
    this.setBusy(true);
    let err: unknown;
    try {
      await fn();
    } catch (e) {
      err = e;
    }
    this.setBusy(false);
    if (err) onError?.(err);
  }

  private render(): void {
    if (this.user) this.renderAccount();
    else this.renderAuth();
  }

  private renderAuth(): void {
    this.body.innerHTML = `
      <div class="acc-tabs">
        <button id="acc-tab-login" class="acc-tab active">登录</button>
        <button id="acc-tab-register" class="acc-tab">注册</button>
      </div>
      <label class="acc-field">用户名<input id="acc-username" type="text" maxlength="24" placeholder="3-24 位汉字 / 字母 / 数字" /></label>
      <label class="acc-field">密码<input id="acc-password" type="password" minlength="6" placeholder="至少 6 位" /></label>
      <div class="acc-msg" id="acc-msg"></div>
      <button id="acc-submit" class="primary" ${this.busy ? 'disabled' : ''}>${this.busy ? '请稍候…' : '登录'}</button>
    `;
    const tabLogin = this.body.querySelector('#acc-tab-login') as HTMLButtonElement;
    const tabReg = this.body.querySelector('#acc-tab-register') as HTMLButtonElement;
    const submit = this.body.querySelector('#acc-submit') as HTMLButtonElement;
    let mode: 'login' | 'register' = 'login';
    const setMode = (m: 'login' | 'register') => {
      mode = m;
      tabLogin.classList.toggle('active', m === 'login');
      tabReg.classList.toggle('active', m === 'register');
      submit.textContent = this.busy ? '请稍候…' : (m === 'login' ? '登录' : '注册');
    };
    tabLogin.addEventListener('click', () => setMode('login'));
    tabReg.addEventListener('click', () => setMode('register'));
    submit.addEventListener('click', () => {
      const username = (this.body.querySelector('#acc-username') as HTMLInputElement).value.trim();
      const password = (this.body.querySelector('#acc-password') as HTMLInputElement).value;
      this.run(async () => {
        const err = await this.hooks.onLogin(username, password, mode);
        if (err) throw new Error(err); // 交给 onError 在重绘后写回，避免被 busy 重绘覆盖
        this.close();
      }, (e) => {
        const msg = this.body.querySelector('#acc-msg');
        if (msg) msg.textContent = (e as Error).message;
      });
    });
  }

  private renderAccount(): void {
    const u = this.user!;
    this.body.innerHTML = `
      <div class="acc-who">当前账号：<b>${escapeHtml(u.username)}</b></div>
      <div class="acc-sub">进度会同步到云端，可跨设备继续漫游。</div>
      <div class="acc-msg" id="acc-msg"></div>
      <div class="acc-actions">
        <button id="acc-sync" class="primary" ${this.busy ? 'disabled' : ''}>同步进度</button>
        <button id="acc-logout" ${this.busy ? 'disabled' : ''}>退出登录</button>
        <button id="acc-delete" class="danger" ${this.busy ? 'disabled' : ''}>注销账号</button>
      </div>
    `;
    this.body.querySelector('#acc-sync')?.addEventListener('click', () => {
      this.run(async () => {
        throw new Error(await this.hooks.onSync()); // 同步结果当提示走同一通道
      }, (e) => {
        const msg = this.body.querySelector('#acc-msg');
        if (msg) msg.textContent = (e as Error).message;
      });
    });
    this.body.querySelector('#acc-logout')?.addEventListener('click', () => {
      this.run(async () => { await this.hooks.onLogout(); this.user = null; this.render(); });
    });
    this.body.querySelector('#acc-delete')?.addEventListener('click', () => {
      if (!window.confirm('确定注销账号？云端存档将一并删除，且不可恢复。')) return;
      const password = window.prompt('请输入账号密码以确认注销：');
      if (password === null) return; // 取消
      this.run(
        async () => {
          await this.hooks.onDelete(password);
          this.user = null;
          this.render();
        },
        (e) => {
          const msg = this.body.querySelector('#acc-msg');
          if (msg) msg.textContent = (e as Error).message || '注销失败，请稍后重试。';
        },
      );
    });
  }

  refreshUser(u: CloudUser | null): void {
    this.user = u;
    this.render();
  }
}

function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}
