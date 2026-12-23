/**
 * 账号会话与云存档客户端（对应 server/internal/api）。
 * 令牌存 localStorage（独立 key，不进游戏进度），离线时全部降级为本地存档。
 */
import type { ProgressData } from './persistence';

const SESSION_KEY = 'roaming-yizhou/account/v1';

/** 网络不可达（离线/后端未启动）时的统一提示，替代浏览器原始的 "Failed to fetch"。 */
const NETWORK_ERROR = '无法连接到云存档服务，请检查网络或后端状态后重试。';

export interface CloudUser {
  id: number;
  username: string;
}

export interface CloudProgress {
  data: string;
  updatedAt: string;
  /** 冲突检测基线版本号；-1 = 云端无存档（客户端首次推送） */
  version: number;
}

export interface Session {
  token: string;
  user: CloudUser;
}

export function loadSession(): Session | null {
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const s = JSON.parse(raw) as Session;
    return s && typeof s.token === 'string' && s.user ? s : null;
  } catch {
    return null;
  }
}

export function saveSession(s: Session | null): void {
  try {
    if (s) localStorage.setItem(SESSION_KEY, JSON.stringify(s));
    else localStorage.removeItem(SESSION_KEY);
  } catch {
    /* ignore */
  }
}

/**
 * API 基址：
 * - 显式 VITE_API_BASE 优先；
 * - 生产构建（由 Go 同源托管前端）默认相对路径 ''（同源，无跨域）；
 * - 开发默认 http://localhost:8080。
 */
export const API_BASE: string = ((): string => {
	const env = (import.meta as unknown as { env?: Record<string, string | boolean> }).env ?? {};
	if (typeof env.VITE_API_BASE === 'string') return env.VITE_API_BASE;
	return env.PROD ? '' : 'http://localhost:8080';
})();

export class CloudError extends Error {
  constructor(message: string, readonly status = 0, readonly body?: unknown) {
    super(message);
  }
}

/**
 * 合并本地与云端进度：数组/集合取并集，任务完成取「或」，步骤取更大值。
 * 这样跨设备游玩不会丢进度（云与本地各有独有进度时）。
 */
export function mergeProgress(local: ProgressData, remote: ProgressData): ProgressData {
  const union = (a: string[], b: string[]) => Array.from(new Set([...a, ...b]));
  const quests: Record<string, boolean> = { ...local.quests };
  for (const [k, v] of Object.entries(remote.quests)) quests[k] = !!quests[k] || !!v;
  const steps: Record<string, number> = { ...local.questSteps };
  for (const [k, v] of Object.entries(remote.questSteps)) steps[k] = Math.max(steps[k] ?? 0, v);
  return {
    soundOn: local.soundOn,
    quality: local.quality,
    checkins: union(local.checkins, remote.checkins),
    collected: union(local.collected, remote.collected),
    visited: union(local.visited, remote.visited),
    performed: union(local.performed, remote.performed),
    folkGames: union(local.folkGames, remote.folkGames),
    quests,
    questSteps: steps,
  };
}

export class CloudClient {
  private token: string | null;

  constructor(
    private base: string = API_BASE,
    private onTokenChange: (s: Session | null) => void = () => {},
  ) {
    this.token = loadSession()?.token ?? null;
  }

  get session(): Session | null {
    return loadSession();
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${this.base}${path}`, {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch {
      // fetch 网络层失败（离线/后端未启动）：抛出可读文案，供面板提示
      throw new CloudError(NETWORK_ERROR);
    }
    const text = await res.text();
    let json: unknown = null;
    try { json = text ? JSON.parse(text) : null; } catch { json = null; }
    if (!res.ok) {
      const msg = json && typeof json === 'object' && 'error' in json && typeof json.error === 'string'
        ? json.error
        : `请求失败（${res.status}）`;
      throw new CloudError(msg, res.status, json);
    }
    return json as T;
  }

  async register(username: string, password: string): Promise<Session> {
    const out = await this.request<{ token: string; user: CloudUser }>('POST', '/api/v1/auth/register', { username, password });
    return this.adopt(out.token, out.user);
  }

  async login(username: string, password: string): Promise<Session> {
    const out = await this.request<{ token: string; user: CloudUser }>('POST', '/api/v1/auth/login', { username, password });
    return this.adopt(out.token, out.user);
  }

  private adopt(token: string, user: CloudUser): Session {
    this.token = token;
    const s = { token, user };
    saveSession(s);
    this.onTokenChange(s);
    return s;
  }

  async logout(): Promise<void> {
    try { await this.request('POST', '/api/v1/auth/logout'); } catch { /* 网络失败也本地登出 */ }
    this.token = null;
    saveSession(null);
    this.onTokenChange(null);
  }

  async me(): Promise<CloudUser | null> {
    if (!this.token) return null;
    try {
      const out = await this.request<{ user: CloudUser }>('GET', '/api/v1/auth/me');
      return out.user;
    } catch {
      return null;
    }
  }

  /**
   * 拉取云存档。仅「云端还没有存档」（404）返回 null；
   * 网络/服务端/认证错误抛出，调用方必须区分「无存档」与「拉取失败」，
   * 否则会把拉取失败当成无基线去推送，覆盖其他设备的存档。
   */
  async getProgress(): Promise<CloudProgress | null> {
    if (!this.token) return null;
    try {
      return await this.request<CloudProgress>('GET', '/api/v1/progress');
    } catch (e) {
      if (e instanceof CloudError && e.status === 404) return null;
      throw e;
    }
  }

  /**
   * 推送本地进度；冲突（云端版本更新）时返回服务端版本，由调用方决定合并。
   * baseVersion = -1（缺省）表示本地还没有云端版本（首次推送，允许创建）。
   */
  async putProgress(p: ProgressData, baseVersion = -1): Promise<{ ok: true; updatedAt: string; version: number } | { ok: false; server: CloudProgress }> {
    if (!this.token) return { ok: false, server: { data: '', updatedAt: '', version: -1 } };
    try {
      const out = await this.request<CloudProgress>('PUT', '/api/v1/progress', {
        data: JSON.stringify(p),
        baseVersion,
      });
      return { ok: true, updatedAt: out.updatedAt, version: out.version };
    } catch (e) {
      if (e instanceof CloudError) {
        const conflict = (e.body as { serverData?: CloudProgress } | undefined)?.serverData;
        if (conflict) return { ok: false, server: conflict };
      }
      throw e;
    }
  }

  /** 注销账号（服务端级联删除会话与进度）。需密码再认证（令牌被盗不可仅凭令牌销号）。 */
  async deleteAccount(password: string): Promise<void> {
    await this.request('DELETE', '/api/v1/account', { password });
    this.token = null;
    saveSession(null);
    this.onTokenChange(null);
  }
}

/**
 * 用给定进度强制覆盖云端（「清空进度」用）。
 * 基线未知（-1）或过期时服务端返回 409 + 当前版本，用该版本再推一次即可；
 * 最多两轮，返回最终新版本；失败/无云存档权限返回 null，网络错误向上抛出。
 */
export async function overwriteCloudProgress(
  client: Pick<CloudClient, 'putProgress'>,
  progress: ProgressData,
  baseVersion: number,
): Promise<number | null> {
  let base = baseVersion;
  for (let i = 0; i < 2; i++) {
    const res = await client.putProgress(progress, base);
    if (res.ok) return res.version;
    if (res.server.version < 0) return null;
    base = res.server.version;
  }
  return null;
}
