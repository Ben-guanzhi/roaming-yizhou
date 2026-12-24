/**
 * 真实浏览器端到端冒烟测试（零新增依赖，经 CDP 驱动本机 Chromium/Edge）。
 *
 * 用法：npm run test:e2e
 * 可选环境变量：
 *   EDGE_PATH / CHROME_PATH  浏览器可执行文件（默认自动探测 Edge/Chrome）
 *   E2E_PORT                 CDP 调试端口（默认 9444）
 *   E2E_TARGET               go | vite（默认 go：Go 服务托管 dist = 真实部署面，
 *                            校验安全头/CSP；无 go 工具链或 dist 缺失时回退 vite preview）
 *
 * 覆盖：主菜单 → 五场景逐一进入/返回、暂停/任务/拍照模态互斥、账号面板输入守卫、
 * 实机移动与边界内约束、CSP 无违规（go 模式）、控制台零异常。
 * 不进 npm test（不拖慢单测）；CI 走 .github/workflows/ci.yml 的 e2e job（runner 预装 Chrome）。
 */
import { spawn, execFileSync } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync, rmSync } from 'node:fs';

const VITE_PORT = Number(process.env.E2E_VITE_PORT ?? 5199);
const GO_PORT = Number(process.env.E2E_GO_PORT ?? 5299);
const CDP_PORT = Number(process.env.E2E_PORT ?? 9444);
const TARGET = process.env.E2E_TARGET ?? 'auto';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 优先真实部署面：Go 服务托管 dist（HandleStatic + 安全头 + CSP）。不可用则回退。 */
async function spawnAppServer(root) {
  const dist = join(root, 'dist');
  const wantGo = TARGET === 'go' || TARGET === 'auto';
  if (wantGo && existsSync(join(dist, 'index.html'))) {
    let hasGo = true;
    try { execFileSync('go', ['version'], { stdio: 'ignore' }); } catch { hasGo = false; }
    if (hasGo) {
      const dbPath = join(root, '.e2e-go.db');
      const bin = join(tmpdir(), `ry-e2e-server${process.platform === 'win32' ? '.exe' : ''}`);
      try {
        execFileSync('go', ['build', '-o', bin, './cmd/server'], { cwd: join(root, 'server'), stdio: 'ignore' });
      } catch {
        console.warn('[e2e] go build 失败，回退 vite preview');
        return viteFallback(root);
      }
      const app = spawn(bin, [], {
        env: { ...process.env, PORT: `127.0.0.1:${GO_PORT}`, DB_PATH: dbPath, STATIC_DIR: dist },
        stdio: 'ignore', detached: false,
      });
      const url = `http://127.0.0.1:${GO_PORT}/`;
      const ok = await probeReady(url, 60000).catch(() => false);
      if (ok) {
        return {
          app, url, mode: 'go',
          kill: () => {
            app.kill();
            try {
              for (const suffix of ['', '-wal', '-shm']) rmSync(dbPath + suffix, { force: true });
              rmSync(bin, { force: true });
            } catch { /* Windows 下进程未退净时文件占用，忽略 */ }
          },
        };
      }
      app.kill();
      rmSync(bin, { force: true });
      console.warn('[e2e] Go 服务未就绪，回退 vite preview');
    } else if (TARGET === 'go') {
      throw new Error('E2E_TARGET=go 但未找到 go 工具链');
    }
  }
  return viteFallback(root);
}

function viteFallback(root) {
  const vite = spawn(process.execPath, [
    join(root, 'node_modules/vite/bin/vite.js'),
    'preview', '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort',
  ], { stdio: 'ignore', detached: false });
  const url = `http://127.0.0.1:${VITE_PORT}/`;
  return probeReady(url, 30000).then(() => ({ app: vite, url, mode: 'vite', kill: () => vite.kill() }));
}

async function probeReady(url, timeoutMs) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const r = await fetch(url);
      if (r.ok) return true;
    } catch { /* 还没起来 */ }
    await sleep(300);
  }
  return false;
}

function findBrowser() {
  const candidates = [
    process.env.EDGE_PATH, process.env.CHROME_PATH,
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    '/usr/bin/microsoft-edge', '/usr/bin/google-chrome', '/usr/bin/chromium',
  ];
  const p = candidates.find((c) => c && existsSync(c));
  if (!p) throw new Error('未找到 Chromium 系浏览器；请设置 EDGE_PATH 或 CHROME_PATH');
  return p;
}

async function waitFor(fn, timeoutMs, label) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    try { return await fn(); } catch (e) { last = e; }
    await sleep(200);
  }
  throw new Error(`等待超时：${label}（${last?.message ?? ''}）`);
}

async function main() {
  const browser = findBrowser();
  const profile = await mkdtemp(join(tmpdir(), 'ry-e2e-'));
  const server = await spawnAppServer(process.cwd());
  const BASE = server.url;
  const edge = spawn(browser, [
    '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
    '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--no-first-run', '--no-default-browser-check',
    // CI（GitHub-hosted runner）可能无可用沙箱初始化环境，直接禁沙箱（一次性本地配置档案）
    ...(process.env.CI ? ['--no-sandbox'] : []),
    'about:blank',
  ], { stdio: 'ignore', detached: false });

  let ws;
  try {
    await waitFor(async () => {
      const r = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`);
      if (!r.ok) throw new Error(`CDP ${r.status}`);
      return true;
    }, 30000, 'CDP');
    // 新建独立标签，避免干扰用户已有页面
    const tab = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json/new?${encodeURIComponent('about:blank')}`, { method: 'PUT' })).json();
    ws = new WebSocket(tab.webSocketDebuggerUrl);
    let id = 0;
    const pending = new Map();
    const exceptions = [];
    await new Promise((res, rej) => {
      ws.addEventListener('open', res, { once: true });
      ws.addEventListener('error', rej, { once: true });
    });
    ws.addEventListener('message', (ev) => {
      const msg = JSON.parse(ev.data);
      if (msg.id && pending.has(msg.id)) {
        const p = pending.get(msg.id);
        pending.delete(msg.id);
        msg.error ? p.rej(new Error(JSON.stringify(msg.error))) : p.res(msg.result);
      } else if (msg.method === 'Runtime.exceptionThrown') {
        exceptions.push(msg.params.exceptionDetails?.exception?.description ?? msg.params.exceptionDetails?.text ?? 'unknown');
      } else if (msg.method === 'Security.securityPolicyViolation') {
        const v = msg.params;
        exceptions.push(`CSP ${v.violatedDirective ?? '?'} ${v.blockedURI ?? ''}`);
      }
    });
    const send = (method, params = {}) => new Promise((res, rej) => {
      const mid = ++id;
      pending.set(mid, { res, rej });
      ws.send(JSON.stringify({ id: mid, method, params }));
    });
    const ev = async (expr) => {
      const o = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
      if (o.exceptionDetails) throw new Error(o.exceptionDetails.exception?.description ?? o.exceptionDetails.text);
      return o.result?.value;
    };
    const key = async (code, name, vk) => {
      for (const type of ['keyDown', 'keyUp']) {
        await send('Input.dispatchKeyEvent', { type, code, key: name, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk });
      }
    };
    const assert = (cond, msg) => { if (!cond) throw new Error(`断言失败：${msg}`); };
    const visible = (sel) => `!document.querySelector('${sel}').classList.contains('hidden')`;

    // go 模式：真实部署面必须带安全头（与 Go 服务单测同口径）
    if (server.mode === 'go') {
      const head = await fetch(BASE);
      const csp = head.headers.get('content-security-policy') ?? '';
      assert(head.headers.get('x-content-type-options') === 'nosniff', 'go 模式缺 nosniff 响应头');
      assert(head.headers.get('x-frame-options') === 'DENY', 'go 模式缺 X-Frame-Options');
      assert(csp.includes("script-src 'self'") && csp.includes("connect-src 'self'"), 'go 模式缺 CSP 关键指令');
    }

    await send('Page.enable');
    await send('Runtime.enable');
    await send('Security.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 1, mobile: false });
    await send('Page.navigate', { url: BASE });
    await waitFor(async () => {
      const ok = await ev(`!!document.querySelector('.scene-card[data-scene=sipailou]')`);
      if (!ok) throw new Error('主菜单未渲染');
      return true;
    }, 20000, '主菜单渲染');
    await ev(`localStorage.removeItem('roaming-yizhou/progress/v1'); window.confirm = () => true; 'ok'`);

    // 1. 进入场景
    await ev(`document.querySelector('.scene-card[data-scene=sipailou]').click(); 'ok'`);
    await waitFor(async () => {
      const ok = await ev(`${visible('#hud')} && document.querySelector('#menu').classList.contains('hidden')`);
      if (!ok) throw new Error('场景未进入');
      return true;
    }, 20000, '进入四牌楼');
    await sleep(1200);

    // 2. 模态互斥：暂停 → 任务面板 → 拍照模式
    await key('Escape', 'Escape', 27);
    await sleep(250);
    assert(await ev(visible('#pause-panel')), 'Esc 应打开暂停面板');
    await ev(`document.querySelector('#btn-quest').click(); 'ok'`);
    await sleep(250);
    assert(await ev(`${visible('#quest-panel')} && document.querySelector('#pause-panel').classList.contains('hidden')`), '任务面板应互斥于暂停');
    await ev(`document.querySelector('#quest-close').click(); 'ok'`);
    await sleep(200);
    assert(await ev(`document.querySelector('#quest-panel').classList.contains('hidden')`), '关闭任务面板应隐藏面板');
    await key('Escape', 'Escape', 27);
    await sleep(250);
    await key('Escape', 'Escape', 27);
    await sleep(250);
    await key('KeyP', 'p', 80);
    await sleep(250);
    assert(await ev(`document.querySelector('#hud').classList.contains('hidden') && ${visible('#photo-hint')}`), 'P 应进入拍照模式');
    await key('KeyP', 'p', 80);
    await sleep(250);
    assert(await ev(`${visible('#hud')} && document.querySelector('#photo-hint').classList.contains('hidden')`), 'P 应退出拍照模式');

    // 3. 账号面板输入守卫：表单内打字不驱动角色移动、不触发暂停
    const before = await ev(`JSON.stringify(window.__playerPos)`);
    await key('Escape', 'Escape', 27);
    await sleep(200);
    if (await ev(visible('#pause-panel'))) { await key('Escape', 'Escape', 27); await sleep(200); }
    await ev(`document.querySelector('#btn-account').click(); 'ok'`);
    await sleep(250);
    assert(await ev(visible('#account-panel')), '账号面板应打开');
    for (const [code, name, vk] of [['KeyW', 'w', 87], ['KeyA', 'a', 65], ['Space', ' ', 32]]) {
      await key(code, name, vk);
    }
    await sleep(250);
    assert(!(await ev(visible('#pause-panel'))), '输入守卫：模态内 W/A/Space 不应打开暂停');
    await ev(`document.querySelector('#account-close').click(); 'ok'`);
    await sleep(200);
    assert(await ev(`JSON.stringify(window.__playerPos)`) === before, '输入守卫：模态内按键不应移动玩家');

    // 4. 边界碰撞：向北（W）持续走 12 秒，玩家应在界内且确实发生了位移
    // （边界阻挡的精确几何由 tests/player-bounds.test.ts 覆盖，此处验证浏览器实机链路）
    await send('Input.dispatchKeyEvent', { type: 'keyDown', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
    await sleep(12000);
    await send('Input.dispatchKeyEvent', { type: 'keyUp', code: 'KeyW', key: 'w', windowsVirtualKeyCode: 87, nativeVirtualKeyCode: 87 });
    const pos = await ev(`window.__playerPos`);
    assert(pos && pos.x >= -55 && pos.x <= 55 && pos.z >= -55 && pos.z <= 55, `玩家越出边界：${JSON.stringify(pos)}`);
    assert(pos && pos.z < 0, `玩家未能沿 W 移动：${JSON.stringify(pos)}`);

    // 5. 返回主菜单
    await key('Escape', 'Escape', 27);
    await sleep(250);
    await ev(`document.querySelector('#btn-back').click(); 'ok'`);
    await waitFor(async () => {
      const ok = await ev(`${visible('#menu')} && document.querySelector('#hud').classList.contains('hidden')`);
      if (!ok) throw new Error('未返回主菜单');
      return true;
    }, 20000, '返回主菜单');

    // 6. 逐个进入其余四个场景再返回（场景切换/dispose 实机冒烟）
    for (const id of ['huaiyuan', 'xiajian', 'market', 'longji']) {
      const card = `document.querySelector('.scene-card[data-scene=${id}]')`;
      await ev(`if (!${card}) throw new Error('缺少场景入口 ${id}'); ${card}.click(); 'ok'`);
      await waitFor(async () => {
        const ok = await ev(`${visible('#hud')} && document.querySelector('#menu').classList.contains('hidden')`);
        if (!ok) throw new Error(`进入场景 ${id} 失败`);
        return true;
      }, 20000, `进入 ${id}`);
      await sleep(600);
      await key('Escape', 'Escape', 27);
      await sleep(250);
      await ev(`document.querySelector('#btn-back').click(); 'ok'`);
      await waitFor(async () => {
        const ok = await ev(`${visible('#menu')} && document.querySelector('#hud').classList.contains('hidden')`);
        if (!ok) throw new Error(`返回主菜单失败（${id}）`);
        return true;
      }, 20000, `返回菜单 ${id}`);
    }

    assert(exceptions.length === 0, `控制台异常/CSP 违规：${exceptions.join(' | ')}`);
    console.log(`E2E 冒烟通过（目标 ${server.mode}）：菜单/五场景进出/模态/输入守卫/硬边界/返回菜单，零异常${server.mode === 'go' ? '、零 CSP 违规' : ''}。`);
  } finally {
    ws?.close();
    edge.kill();
    server.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
