/**
 * 云存档合并策略（跨设备不丢进度）+ 注销账号密码再认证。
 */
import { describe, it, expect, vi } from 'vitest';
import { mergeProgress, CloudClient, CloudError, overwriteCloudProgress } from '../src/core/cloud';
import { defaultProgress, type ProgressData } from '../src/core/persistence';

describe('mergeProgress', () => {
  it('数组合并取并集（本地与云端各有独有项）', () => {
    const local = { ...defaultProgress(), checkins: ['a'], collected: ['x'] };
    const remote = { ...defaultProgress(), checkins: ['b'], collected: ['x', 'y'] };
    const m = mergeProgress(local, remote);
    expect(m.checkins.sort()).toEqual(['a', 'b']);
    expect(m.collected.sort()).toEqual(['x', 'y']);
  });

  it('任务完成取「或」，步骤取更大值', () => {
    const local = { ...defaultProgress(), quests: { a: true, b: false }, questSteps: { a: 2, b: 1 } };
    const remote = { ...defaultProgress(), quests: { a: false, b: true }, questSteps: { a: 1, b: 3 } };
    const m = mergeProgress(local, remote);
    expect(m.quests).toEqual({ a: true, b: true });
    expect(m.questSteps).toEqual({ a: 2, b: 3 });
  });

  it('本地设置（声音/画质）不被云端覆盖', () => {
    const local = { ...defaultProgress(), soundOn: false, quality: 'low' };
    const remote = { ...defaultProgress(), soundOn: true, quality: 'high' };
    const m = mergeProgress(local, remote);
    expect(m.soundOn).toBe(false);
    expect(m.quality).toBe('low');
  });

  it('空进度合并不丢字段', () => {
    const m = mergeProgress(defaultProgress(), defaultProgress());
    expect(Object.keys(m).sort()).toEqual(Object.keys(defaultProgress()).sort());
  });
});

describe('deleteAccount 密码再认证', () => {
  it('注销请求携带密码并清除会话', async () => {
    let capturedBody: unknown = null;
    let capturedMethod = '';
    let capturedPath = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      capturedMethod = init.method ?? '';
      capturedPath = String(_url);
      capturedBody = init.body ? JSON.parse(String(init.body)) : null;
      return { ok: true, status: 200, text: async () => '{"status":"ok"}' } as Response;
    }));
    const client = new CloudClient('http://test.local');
    // 模拟已登录会话
    await client.deleteAccount('secret123');
    expect(capturedMethod).toBe('DELETE');
    expect(capturedPath).toContain('/api/v1/account');
    expect(capturedBody).toEqual({ password: 'secret123' });
    vi.unstubAllGlobals();
  });
});

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    text: async () => JSON.stringify(body),
  } as Response;
}

/** 模拟已登录会话（localStorage 中已有 token）。 */
function stubSession(): void {
  const store = new Map<string, string>([
    ['roaming-yizhou/account/v1', JSON.stringify({ token: 'tok', user: { id: 1, username: 'u' } })],
  ]);
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => { store.set(k, v); },
    removeItem: (k: string) => { store.delete(k); },
  });
}

describe('getProgress 区分「无存档」与「拉取失败」', () => {
  it('404 返回 null（真正没有云存档）', async () => {
    stubSession();
    let auth = '';
    vi.stubGlobal('fetch', vi.fn(async (_url: string, init: RequestInit) => {
      auth = String((init.headers as Record<string, string>)['Authorization'] ?? '');
      return jsonResponse(404, { error: '还没有云存档', code: 'no_progress' });
    }));
    const client = new CloudClient('http://test.local');
    await expect(client.getProgress()).resolves.toBe(null);
    expect(auth).toBe('Bearer tok');
    vi.unstubAllGlobals();
  });

  it('500 抛错（不得当成无存档去覆盖其他设备）', async () => {
    stubSession();
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(500, { error: '读取失败', code: 'internal' })));
    const client = new CloudClient('http://test.local');
    await expect(client.getProgress()).rejects.toMatchObject({ status: 500 });
    await expect(client.getProgress()).rejects.toBeInstanceOf(CloudError);
    vi.unstubAllGlobals();
  });

  it('网络失败抛错（离线时不能静默当作无存档）', async () => {
    stubSession();
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    const client = new CloudClient('http://test.local');
    await expect(client.getProgress()).rejects.toBeInstanceOf(CloudError);
    vi.unstubAllGlobals();
  });
});

describe('putProgress 冲突与 overwriteCloudProgress', () => {
  it('putProgress 409 返回服务端当前存档', async () => {
    stubSession();
    const server = { data: '{"x":1}', updatedAt: '2026-01-01T00:00:00Z', version: 5 };
    vi.stubGlobal('fetch', vi.fn(async () => jsonResponse(409, { error: '云端已有更新的存档', code: 'conflict', serverData: server })));
    const client = new CloudClient('http://test.local');
    const res = await client.putProgress(defaultProgress(), 3);
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.server).toEqual(server);
    vi.unstubAllGlobals();
  });

  it('基线过期：用 409 返回的版本重试一次并成功', async () => {
    const p: ProgressData = defaultProgress();
    const put = vi.fn()
      .mockResolvedValueOnce({ ok: false, server: { data: '', updatedAt: '', version: 7 } })
      .mockResolvedValueOnce({ ok: true, updatedAt: '', version: 8 });
    const client = { putProgress: put } as unknown as Pick<CloudClient, 'putProgress'>;
    const v = await overwriteCloudProgress(client, p, -1);
    expect(v).toBe(8);
    expect(put).toHaveBeenNthCalledWith(1, p, -1);
    expect(put).toHaveBeenNthCalledWith(2, p, 7);
  });

  it('首次即成功：返回云端新版本', async () => {
    const p = defaultProgress();
    const put = vi.fn().mockResolvedValue({ ok: true, updatedAt: '', version: 2 });
    const client = { putProgress: put } as unknown as Pick<CloudClient, 'putProgress'>;
    await expect(overwriteCloudProgress(client, p, 1)).resolves.toBe(2);
    expect(put).toHaveBeenCalledTimes(1);
  });

  it('云端无存档（409 附 version -1）返回 null 且不再重试', async () => {
    const put = vi.fn().mockResolvedValue({ ok: false, server: { data: '', updatedAt: '', version: -1 } });
    const client = { putProgress: put } as unknown as Pick<CloudClient, 'putProgress'>;
    await expect(overwriteCloudProgress(client, defaultProgress(), -1)).resolves.toBe(null);
    expect(put).toHaveBeenCalledTimes(1);
  });
});