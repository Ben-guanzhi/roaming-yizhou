# 设计债处理（WP6）

> 把"设计限制"变成"有意识的选择"：能补的补、不补的写明理由。

---

## 1. 竹筏划桨加/减速

### 现状
- 竹筏沿河道固定折线自动漂流（`xiajian` 场景 `raftT` 递增），玩家只能横向偏移（`raftOffset ±2.2`），靠岸后横向输入冻结。
- `Player.updateOnRaft()` 接收 `lateral` 输入，仅控制横向偏移。

### 评估
| 项 | 说明 |
|---|---|
| 最小实现 | `scene.onRaftInput(lateral, forward)` 扩展：`forward` 控制速度加成（`raftT += (baseSpeed + forward * accel) * dt`） |
| 成本 | 中等：需修改 xiajian 场景 raft 更新逻辑 + 速度变化测试 |
| 收益 | 低：竹筏是观光体验，自动漂流保证玩家看到完整航线风景 |
| 风险 | 速度失控可能卡在河道拐角；需额外碰撞/边界检测 |

### 结论：不值得做
自动漂流是**有意识的设计选择**，保证玩家体验完整航线（不因操作失误错过风景）。划桨加/减速增加复杂度但收益低，且可能破坏观光体验。保留现状。

### 理由记录
- R3（竹筏固定折线自动漂流：无自由划桨物理）已知限制，设计上已确认。
- 若未来需要，最小实现路径：扩展 `onRaftInput` 签名 + 场景 raftT 速度控制，不改 `player.update` 主路径（C2）。

---

## 2. 世界边界：软钳制 + 四面硬碰撞体（已实施）

### 现状
- 五个场景通过 `player.setWorldBoundaryColliders(bounds)` 注册与 `WorldBounds` 同源的四面硬碰撞体（厚 4，从边界向外延伸），并保留 `clampToWorldBounds` 软钳制兜底；玩家无法走出地面悬空，出生点与可达性测试消费同一套边界约束。

### 方案对比

| 方案 | 成本 | 收益 | 推荐 |
|---|---|---|---|
| **A 软钳制**（纯函数 clamp） | 低：`clampToWorldBounds` 纯函数 + `setWorldBounds` + 场景设置边界 | 中：防止走出地面 | **已实施** |
| **B 视觉遮蔽强化**（增雾密度） | 低：调 fogNear/fogFar | 低：治标不治本 | 不推荐 |

### 实施
- `player.ts`：`WorldBounds` 接口 + `clampToWorldBounds(x, z, bounds)` 纯函数（可单测）+ `setWorldBounds/clearWorldBounds` 方法；后续新增 `setWorldBoundaryColliders(bounds)` 注册四面硬墙（厚 4，从边界外推，墙宽覆盖四角）。
- `Player.update()` 和 `updateOnRaft()` 中 resolveCollision 后应用 clamp 兜底。
- `SceneBase.init()` 同步清除 worldBounds（与 clearColliders 一致）。
- 各场景 `create()` 中调用 `setWorldBoundaryColliders`（地面半尺寸 - 5 单位边距）：

| 场景 | 地面尺寸 | bounds |
|---|---|---|
| sipailou | 120×120 | ±55 |
| huaiyuan | 220×220 | ±105 |
| xiajian | 220×220 | ±105 |
| market | 66×66 | ±30 |
| longji | 130×130 | ±60 |

### 验证
- `resolveCollision` 已有单测；`clampToWorldBounds` 为纯函数，可单测；`tests/player-bounds.test.ts` 另测四面硬墙按要求阻挡向外移动、不阻挡向内移动，停止位置与软钳制边界一致。
- scene-reachability 测试全过（出生点在 bounds 内，交互点在硬边界约束下可达；每场景断言碰撞体数 ≥ 4）。

---

## 3. 光照：顶点色/平面阴影替代实时阴影

### 现状
- 无实时阴影/反射，以雾 + 顶点光替代（R4）。
- 天空穹顶、云层、人形均有顶点色；人形用 `shade()` 假阴影。

### 评估

| 方案 | Draw Call 影响 | GPU 开销 | 可行性 |
|---|---|---|---|
| **实时阴影**（ShadowMap） | 每个阴影投射物体 +1 pass，Draw Call 翻倍 | 高（深度渲染 + PCF 滤波） | 与 C11（<150）和 C4（零外部媒体）冲突 |
| **顶点色/平面阴影**（现状） | 0 额外 DC | 低（顶点色在合并几何中） | **已实施** |
| **烘焙阴影贴图** | 0 额外 DC（贴图采样） | 中（需贴图资源，违反 C4 零外部媒体） | 不可行（C4） |

### 结论：不值得做实时阴影
现有方案（雾 + 顶点光 + 假阴影）是**有意识的设计选择**：
- 雾提供深度感和遮蔽（远处不可见）。
- 顶点色提供光影渐变（天空穹顶、人形、云层）。
- 假阴影（`shade()`）提供接触阴影暗示。
- 不增 Draw Call，符合 C11 预算。

### 理由记录
- R4（无实时阴影/反射：以雾 + 顶点光替代）已知限制，设计上已确认。
- 若未来需要，应在 C11 预算内评估 ShadowMap 的 Draw Call 增量（每个投射物体 +1 pass），且需用户批准（C11/C12）。

---

## 总结

| 设计债 | 结论 | 是否实施 |
|---|---|---|
| 竹筏划桨加/减速 | 不值得做（自动漂流是设计选择） | 否（写明理由） |
| 世界边界软钳制 + 硬碰撞体 | 值得做（成本低，收益中） | **是**（clampToWorldBounds + setWorldBoundaryColliders） |
| 实时阴影 | 不值得做（现有方案是设计选择） | 否（写明理由） |
