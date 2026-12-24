/**
 * 真实浏览器端到端冒烟测试（零新增依赖，经 CDP 驱动本机 Chromium/Edge）。
 *
 * 用法：npm run test:e2e
 * 可选环境变量：
 *   EDGE_PATH / CHROME_PATH  浏览器可执行文件（默认自动探测 Edge/Chrome）
 *   E2E_PORT                 CDP 调试端口（默认 9444）
 *
 * 覆盖：主菜单 → 五场景逐一进入/返回、暂停/任务/拍照模态互斥、账号面板输入守卫、
 * 实机移动与边界内约束、控制台零异常。
 * 不进 npm test / CI（CI 无浏览器，且本脚本只依赖本机已安装的 Chromium 系浏览器）。
 */
import { spawn } from 'node:child_process';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { existsSync } from 'node:fs';

const VITE_PORT = Number(process.env.E2E_VITE_PORT ?? 5199);
const BASE = `http://127.0.0.1:${VITE_PORT}/`;
const CDP_PORT = Number(process.env.E2E_PORT ?? 9444);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
  const vite = spawn(process.execPath, [
    join(process.cwd(), 'node_modules/vite/bin/vite.js'),
    'preview', '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort',
  ], { stdio: 'ignore', detached: false });
  const edge = spawn(browser, [
    '--headless=new', `--remote-debugging-port=${CDP_PORT}`, `--user-data-dir=${profile}`,
    '--disable-gpu-sandbox', '--use-angle=swiftshader', '--enable-unsafe-swiftshader',
    '--no-first-run', '--no-default-browser-check', 'about:blank',
  ], { stdio: 'ignore', detached: false });

  let ws;
  try {
    await waitFor(async () => {
      const r = await fetch(`http://127.0.0.1:${VITE_PORT}/`);
      if (!r.ok) throw new Error(`vite preview ${r.status}`);
    }, 30000, 'vite preview');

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

    await send('Page.enable');
    await send('Runtime.enable');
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

    assert(exceptions.length === 0, `控制台异常：${exceptions.join(' | ')}`);
    console.log('E2E 冒烟通过：菜单/五场景进出/模态/输入守卫/硬边界/返回菜单，零异常。');
  } finally {
    ws?.close();
    edge.kill();
    vite.kill();
    await rm(profile, { recursive: true, force: true }).catch(() => {});
  }
}

main().catch((e) => { console.error(e); process.exit(1); });
