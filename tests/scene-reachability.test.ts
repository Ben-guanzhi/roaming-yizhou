/**
 * 场景可达性回归：所有交互点都必须能走到（BFS 从出生点出发，在碰撞体约束下）。
 *
 * 背景：两个真实缺陷都是「坐标写进了碰撞体里」导致交互永远触发不了——
 *  - 怀远 5 家商铺打卡点写在铺心 (x=±9.5)，玩家最多走到 ±4.75（距 5.0 > 半径 2.6）
 *  - 下枧河出生点 (3,-42) 落在水域碰撞盒内，玩家一步都动不了
 * 这个测试把「出生点可达 + 每个交互点在交互半径内有可达站位」钉死。
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { SipailouScene } from '../src/scenes/sipailou';
import { HuaiyuanScene } from '../src/scenes/huaiyuan';
import { XiajianScene } from '../src/scenes/xiajian';
import { MarketScene } from '../src/scenes/market';
import { LongjiScene } from '../src/scenes/longji';
import type { SceneModule } from '../src/core/sceneManager';
import type { Collider } from '../src/core/types';
import { PLAYER_RADIUS } from '../src/player/player';

// 怀远/下枧河建水面纹理时用 document.createElement('canvas')：node 环境补一个最小 stub。
beforeAll(() => {
  if (typeof (globalThis as { document?: unknown }).document === 'undefined') {
    const noop = () => {};
    const ctx2d = new Proxy({}, { get: () => noop, set: () => true });
    (globalThis as { document?: unknown }).document = {
      createElement: () => ({ width: 0, height: 0, getContext: () => ctx2d, style: {} }),
    };
  }
});

const STEP = 0.5;

/** 造一个最小 SceneContext（只需要 create 里用到的那几样）。收集 addCollider 的碰撞体。 */
function makeCtx(scene: SceneModule, spawn: { x: number; z: number }, colliders: Collider[]): unknown {
  return {
    scene: scene.scene,
    player: {
      teleport: (x: number, z: number) => { spawn.x = x; spawn.z = z; },
      clearColliders: () => { colliders.length = 0; },
      clearWorldBounds: () => {},
      setWorldBounds: () => {},
      setWorldBoundaryColliders: (b: { minX: number; maxX: number; minZ: number; maxZ: number }) => {
        // 与 Player.setWorldBoundaryColliders 同款四面硬碰撞体（厚 2，与边界重叠 PLAYER_RADIUS）
        const wallT = 4;
        const spanX = b.maxX - b.minX + 2 * wallT;
        const spanZ = b.maxZ - b.minZ + 2 * wallT;
        const cx = (b.minX + b.maxX) / 2;
        const cz = (b.minZ + b.maxZ) / 2;
        colliders.push(
          { cx, cz: b.minZ - wallT, hx: spanX / 2, hz: wallT },
          { cx, cz: b.maxZ + wallT, hx: spanX / 2, hz: wallT },
          { cx: b.minX - wallT, cz, hx: wallT, hz: spanZ / 2 },
          { cx: b.maxX + wallT, cz, hx: wallT, hz: spanZ / 2 },
        );
      },
      addCollider: (c: Collider) => { colliders.push(c); },
      leaveRaft: () => {},
      boardRaft: () => {},
      isOnRaft: false,
      position: { x: 0, y: 0, z: 0 },
    },
    hud: { showQuestDone: () => {} },
  };
}

/** 玩家在该点是否与任一碰撞体重叠（轴分离解算的判定同款：|dx| < hx+r 且 |dz| < hz+r）。 */
function blocked(x: number, z: number, colliders: readonly Collider[]): boolean {
  for (const c of colliders) {
    if ('r' in c && typeof c.r === 'number') {
      if (Math.hypot(x - c.cx, z - c.cz) < c.r + PLAYER_RADIUS) return true;
    } else {
      const b = c as { cx: number; cz: number; hx: number; hz: number };
      if (Math.abs(x - b.cx) < b.hx + PLAYER_RADIUS && Math.abs(z - b.cz) < b.hz + PLAYER_RADIUS) return true;
    }
  }
  return false;
}

/** 从出生点做网格 BFS，返回可达格集合（key = 量化坐标）。
 * 注意：必须用 FIFO（shift）队列 + 足够大的节点上限。固定节点上限下，用 `pop()`
 * （LIFO）会退化成「先发现的格必须全部展开完才展开新的」，上限一截断就会漏掉
 * 已发现但尚未展开的格，把本可达的点误判为不可达（实测怀远/下枧河/集市全部交互点
 * 都真实可达，只是 BFS 截断不全）。
 */
function reachable(spawn: { x: number; z: number }, colliders: readonly Collider[]): Set<string> {
  const key = (x: number, z: number) => `${Math.round(x / STEP)},${Math.round(z / STEP)}`;
  const seen = new Set<string>([key(spawn.x, spawn.z)]);
  const queue: Array<[number, number]> = [[spawn.x, spawn.z]];
  // 限制搜索范围（场景都不大；避免无限扩散）。上限取远超单场景开放区域（220² 地面
  // 对应最多约 10⁵ 个 0.5 量化格），FIFO 保证截断前遍历完整连通区域。
  const LIMIT = 500000;
  while (queue.length && seen.size < LIMIT) {
    const [x, z] = queue.shift()!;
    for (const [dx, dz] of [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]] as const) {
      const nx = x + dx;
      const nz = z + dz;
      if (Math.abs(nx) > 80 || Math.abs(nz) > 80) continue;
      const k = key(nx, nz);
      if (seen.has(k)) continue;
      if (blocked(nx, nz, colliders)) continue;
      seen.add(k);
      queue.push([nx, nz]);
    }
  }
  return seen;
}

interface SceneCase {
  name: string;
  make: () => SceneModule;
}

const CASES: SceneCase[] = [
  { name: '四牌楼', make: () => new SipailouScene() },
  { name: '怀远古镇', make: () => new HuaiyuanScene() },
  { name: '下枧河', make: () => new XiajianScene() },
  { name: '歌圩集市', make: () => new MarketScene() },
  { name: '龙胜梯田', make: () => new LongjiScene() },
];

describe('场景可达性：出生点可达且所有交互点可触发', () => {
  for (const { name, make } of CASES) {
    it(`${name}：create 后碰撞体已注册给玩家（防「构建了但没注册」漏网）`, () => {
      const scene = make();
      const spawn = { x: 0, z: 0 };
      const colliders: Collider[] = [];
      scene.create(makeCtx(scene, spawn, colliders) as never);
      expect(colliders.length, `${name} 未向玩家注册任何碰撞体`).toBeGreaterThan(0);
      // 硬边界碰撞体：四面各一道（防止走出地面悬空，出生点/可达性校验与运行时同源）
      expect(colliders.length, `${name} 缺少四面硬边界碰撞体`).toBeGreaterThanOrEqual(4);
    });

    it(`${name}：出生点不在碰撞体内`, () => {
      const scene = make();
      const spawn = { x: 0, z: 0 };
      const colliders: Collider[] = [];
      scene.create(makeCtx(scene, spawn, colliders) as never);
      expect(blocked(spawn.x, spawn.z, colliders)).toBe(false);
    });

    it(`${name}：交互点站位在硬边界内可达`, () => {
      const scene = make();
      const spawn = { x: 0, z: 0 };
      const colliders: Collider[] = [];
      scene.create(makeCtx(scene, spawn, colliders) as never);
      const seen = reachable(spawn, colliders);
      expect(seen.size).toBeGreaterThan(1);

      const defs = scene.interactions.defsOf();
      expect(defs.length).toBeGreaterThan(0);

      const unreachable: string[] = [];
      for (const d of defs) {
        let ok = false;
        // 在交互半径内找一圈可达站位（网格量化容差 0.5）
        for (let a = 0; a < 36 && !ok; a++) {
          for (let r = 0; r <= d.radius - 0.05 && !ok; r += STEP) {
            const x = d.x + Math.cos((a / 36) * Math.PI * 2) * r;
            const z = d.z + Math.sin((a / 36) * Math.PI * 2) * r;
            if (seen.has(`${Math.round(x / STEP)},${Math.round(z / STEP)}`)) ok = true;
          }
        }
        if (!ok) unreachable.push(`${d.id}(${d.x},${d.z}) r=${d.radius}`);
      }
      expect(unreachable, `${name} 不可达交互点: ${unreachable.join(', ')}`).toEqual([]);
    });
  }
});

/**
 * 资源释放回归（P2-1）：dispose 后场景不得残留任何子节点 / 碰撞体 / 交互点。
 * 历史缺陷：场景各自为政的 dispose 漏掉部分几何或碰撞体，切场景后内存与
 * 碰撞体累积。基类 disposeCore 模板统一释放，本测试把「切场景零残留」钉死。
 */
describe('场景释放：dispose 后零残留（往返 3 次）', () => {
  for (const { name, make } of CASES) {
    it(`${name}：create/dispose 往返 3 次，无资源累积`, () => {
      const scene = make();
      const spawn = { x: 0, z: 0 };
      const round = () => {
        const colliders: Collider[] = [];
        scene.create(makeCtx(scene, spawn, colliders) as never);
        expect(colliders.length).toBeGreaterThan(0);
        scene.dispose(makeCtx(scene, spawn, colliders) as never);
        expect(scene.scene.children.length, `${name} dispose 后残留子节点`).toBe(0);
        expect(colliders.length, `${name} dispose 后残留碰撞体`).toBe(0);
        expect(scene.interactions.defsOf().length, `${name} dispose 后残留交互点`).toBe(0);
      };
      round(); round(); round();
    });
  }
});
