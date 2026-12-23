# 新增场景操作手册（WP3-4）

> 目标：让"加一个场景"变成填空题，而不是改引擎。
> 参考实现：`src/scenes/longji.ts`（龙胜梯田，WP3 示例）。

---

## 10 步清单

### Step 1：创建场景文件
在 `src/scenes/<id>.ts` 新建文件，继承 `SceneBase`：

```ts
import * as THREE from 'three';
import { buildMergedBoxGeometry, meshFromMerged, planeMesh, buildGrassTufts, buildPineTreeInstances, type BoxPart } from '../core/assets';
import { P, GROUND_COOL, FOG_COOL, SKY_TOP_COOL, SKY_MID_COOL } from '../core/palette';
import { SceneBase, type SceneEnv } from '../core/sceneBase';
import type { SceneContext } from '../core/sceneManager';
import { makeInteractStrategy, stageDialogId } from '../interactions/strategies';
import type { InteractDef } from '../core/types';

const C = { ground: GROUND_COOL, /* 场景调色板 */ };
const ENV: SceneEnv = { fogNear: 35, fogFar: 130, fogColor: FOG_COOL, skyTop: SKY_TOP_COOL, skyMid: SKY_MID_COOL, hemi: { sky: 0xdcecf5, ground: 0x8a7a5a, intensity: 0.85 }, sun: { color: 0xfff2d8, intensity: 0.8, pos: [20, 40, -10] }, cloudCount: 6, cloudSeed: 21 };

export class XxxScene extends SceneBase {
  readonly sceneKey = '<id>';
  readonly title = '场景中文名';

  create(ctx: SceneContext): void {
    this.init(ctx);
    this.interactions.bindStrategy(makeInteractStrategy(stageDialogId(this.sceneKey)));
    this.buildLighting(ENV);
    // ... 构建几何 ...
    this.registerInteractions();
    ctx.player.teleport(x, z);
    ctx.player.setWorldBounds({ minX: -half, maxX: half, minZ: -half, maxZ: half });
  }
  update(_dt: number): void { this.animateShared(performance.now() / 1000); }
  dispose(_ctx: SceneContext): void { this.disposeCore(); }
}
```

### Step 2：实现 create() 构建流程
顺序：`init` → `bindStrategy` → `buildLighting` → 地面 → 建筑/植被 → 交互注册 → 传送 → 边界。

### Step 3：所有资源经登记器
- 几何体：`this.registerGeo(geo)` 或 `this.addBoxCollider(cx, cz, hx, hz)`
- InstancedMesh：`this.registerInstanced(im)`
- 独占材质：`this.registerOwnedMat(m)`
- NPC：`this.addNpc(geo, x, z, rotY)`（自动登记几何）
- 碰撞体：`this.colliders.push(...)` 然后 `registerInteractions()` 中 `this.player.addCollider(c)`

### Step 4：种子化散布（禁用 Math.random()）
参照 `buildGrassTufts` / `buildPineTreeInstances` 的 LCG：
```ts
let seed = 42;
function rand() { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 0x100000000; }
```

### Step 5：合并几何减少 Draw Call
- 多个 box 合并为 `buildMergedBoxGeometry(parts)` → 1 DC
- 树木用 `buildPineTreeInstances` → 2 DC（树干 + 冠层）
- 草簇用 `buildGrassTufts` → 1 DC（InstancedMesh）

### Step 6：注册交互点
```ts
private registerInteractions(): void {
  const defs: InteractDef[] = [
    { id: 'npc-xxx', label: 'NPC名', x, z, radius: 2.6, kind: 'npc' },
    { id: 'checkin-xxx', label: '打卡点', x, z, radius: 2.8, kind: 'checkin' },
    { id: 'stage', label: '彩调舞台', x, z, radius: 2.8, kind: 'perform' },
  ];
  for (const d of defs) this.interactions.register(d);
  for (const c of this.colliders) this.player.addCollider(c);
}
```

### Step 7：添加数据配置

**src/data/scenes.ts** — 场景卡片：
```ts
{
  id: '<id>',
  title: '场景名',
  subtitle: '特色 · 特色 · 特色',
  thumb: 'linear-gradient(160deg,#color1 0%,#color2 55%,#color3 100%)',
  desc: '场景描述文案。',
},
```

**src/data/quests.ts** — 任务线（可选，单场景或跨场景）：
```ts
'<id>': {
  id: '<id>', title: '任务名',
  steps: [
    { type: 'talk', target: 'npc-xxx', hint: '提示文案。' },
  ],
  reward: '奖励文案。',
},
```

**src/data/npc.ts** — 对话数据（交互策略依赖）：
```ts
'npc-xxx': { mode: 'sequence', lines: [{ speaker: 'NPC名', text: '台词。' }] },
'stage_<id>': { mode: 'options', prompt: '问题？', options: [
  { label: '正确选项', match: true, reply: '正确回复。' },
  { label: '错误选项', match: false, reply: '错误回复。' },
] },
```

### Step 7.5：新增交互类型（WP3-3）

> 约束 C2：新增交互必须走 `bindStrategy` + `InteractResult`，禁止在 main.ts 增加 switch。

**7.5.1 在 `src/core/types.ts` 添加 `InteractKind` 枚举值：**

```ts
export type InteractKind =
  | 'npc' | 'collect' | 'checkin' | 'stage' | 'perform' | 'song' | 'raft' | 'folkgame'
  | 'your-new-kind';  // ← 新增
```

**7.5.2 在 `src/interactions/registry.ts` 的 `InteractResult` 联合类型添加分支：**

```ts
export type InteractResult =
  | { kind: 'dialog'; data: DialogData; step: { type: string; target: string } }
  | { kind: 'checkin'; id: string }
  | { kind: 'folkgame'; game: 'toss' | 'rhythm' | 'memory'; target: string }
  | { kind: 'raft' }
  | { kind: 'your-new-kind'; /* 自定义字段 */ };  // ← 新增
```

**7.5.3 在 `src/interactions/strategies.ts` 的 `makeInteractStrategy` 中添加 handler：**

```ts
const strategy: InteractStrategySet = {
  // ... 现有策略 ...
  'your-new-kind': (ctx): InteractResult | void => {
    // 从 ctx.def.data 读取参数，产出 InteractResult
    const data = ctx.def.data as { /* 参数类型 */ } | undefined;
    if (!data) return;
    return { kind: 'your-new-kind', /* 字段 */ };
  },
};
```

**7.5.4 在 `src/main.ts` 的交互分发处（`onResult` 回调）处理新 `InteractResult.kind`：**

```ts
if (result.kind === 'your-new-kind') {
  // 执行新交互的模态/进度/存档逻辑
}
```

> **注意**：main.ts 中的 `onResult` 回调是现有交互分发的唯一入口，新增 kind 必须在此处理，但**禁止**在场景代码中直接写进度/弹对话。

---

### Step 7.6：新增小游戏判定（WP3-3）

> 约束：判定逻辑必须是 `interactions/folkgame.ts` 的**纯函数**，rng 可注入（便于测试）。

**7.6.1 在 `src/interactions/folkgame.ts` 添加纯函数：**

```ts
export interface YourGameConfig { /* 参数 */ }
export interface YourGameAttempt { /* 单次尝试 */ }

/** 判定函数：纯函数，rng 可注入。 */
export function judgeYourGame(
  attempt: YourGameAttempt,
  cfg: YourGameConfig,
  rng: () => number = Math.random,
): { hit: boolean; score: number } {
  // 确定性判定逻辑，不依赖 Math.random()（或注入 rng）
  return { hit: true, score: 10 };
}

/** 整局函数：纯函数，返回 { done, failed, score }。 */
export function runYourGame(
  attempts: YourGameAttempt[],
  cfg: YourGameConfig,
  rng: () => number = Math.random,
): { done: boolean; failed: boolean; score: number } {
  // ...
}
```

**7.6.2 在 `src/data/folkgame.ts` 添加配置：**

```ts
export const YOUR_GAME_CFG: YourGameConfig = { /* 参数 */ };
```

**7.6.3 在 `src/interactions/strategies.ts` 的 `folkgame` handler 中注册新游戏类型：**

```ts
folkgame: (ctx): InteractResult | void => {
  const data = ctx.def.data as { game?: 'toss' | 'rhythm' | 'memory' | 'your-game'; questTarget?: string } | undefined;
  if (!data?.game || !data.questTarget) return;
  return { kind: 'folkgame', game: data.game, target: data.questTarget };
},
```

**7.6.4 在 `src/ui/folkgame.ts` 添加 UI 覆盖层**（游戏渲染与输入处理）。

**7.6.5 在 `src/interactions/folkgame.ts` 添加测试**（纯函数，rng 注入）：

```ts
it('judgeYourGame 正确判定', () => {
  const rng = () => 0.5; // 确定性 rng
  expect(judgeYourGame(attempt, cfg, rng).hit).toBe(true);
});
```

### Step 8：注册到 main.ts
```ts
// 导入
import { XxxScene } from './scenes/xxx';
// buildScene switch
case '<id>': return new XxxScene();
// ambient.start 类型断言加 '<id>'
```

### Step 9：注册到 audio.ts（可选）
```ts
export type AmbientProfile = 'sipailou' | 'huaiyuan' | 'xiajian' | 'market' | 'longji' | '<id>';
// ensureRunning 中 drone 频率加分支
```

### Step 10：测试与验证
1. `npx tsc --noEmit` — 零错误
2. `npx vitest run` — 全过（scene-reachability 自动覆盖新场景）
3. `npm run build` — 构建成功
4. 在 `tests/scene-reachability.test.ts` 的 `CASES` 数组添加新场景
5. 在浏览器中确认 drawCalls < 150（`[perf]` 日志）

---

## 常见错误

| 错误 | 原因 | 修复 |
|---|---|---|
| `this.player.clearWorldBounds is not a function` | SceneBase.init 调用了新方法，但测试 mock 未更新 | 在 makeCtx mock 中添加 `clearWorldBounds: () => {}` 和 `setWorldBounds: () => {}` |
| 出生点在碰撞体内 | 出生点坐标落在碰撞体范围内 | 调整 teleport 坐标或碰撞体位置 |
| Draw Call 超标 | 未合并几何，裸建 mesh | 用 `buildMergedBoxGeometry` 合并，或 `InstancedMesh` |
| `Math.random()` 使用 | 违反 C5 | 改用 LCG 种子化随机 |
| 文案硬编码在场景 | 违反 C1 | 移到 `src/data/` |
| 交互无产出 | DIALOGS 中缺少对应 key | 在 `src/data/npc.ts` 添加 `npc-xxx` / `stage_<id>` |
| 资源泄漏 | dispose 未调用 `disposeCore()` | 确保 `dispose()` 调用 `this.disposeCore()` |
| 交互点不可达 | 交互点坐标在碰撞体内 | BFS 可达性测试会报错，调整坐标 |
| `noUnusedLocals` 错误 | 导入了未使用的符号 | 删除未使用的 import |
| 任务线不显示 | QUESTS key 与场景 id 不匹配 | 确保 `questSummary` 遍历所有 QUESTS |
