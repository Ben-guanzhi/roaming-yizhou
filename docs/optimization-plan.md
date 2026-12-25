# 漫游宜州 · 深度分析与优化完善计划

> 状态：**阶段 0–9 全部完成**（2026-12-25），基线已更新；历史 P0/P1/P2/P3 条目保留作决策记录。
> 分析日期：2026-12-21 · 分析方式：全量源码静态审查（前端 34 文件 / 服务端 7 文件 / 测试 12 文件）+ 主代理逐条交叉验证高危论断 + 基线实测。
> 所有高危项（P0）均有代码行级证据，已排除误报。

## 0. 健康基线（实测）

| 检查 | 结果 |
|---|---|
| `npx vitest run` | ✅ 21 文件 / 167 用例全过（8.6s） |
| `npx tsc --noEmit` | ✅ 零错误 |
| `npx vite build` | ✅ 588.57 KB JS（gzip 158.50 KB，主体为 three.js）+ 9.57 KB CSS |
| git | ✅ 仓库已初始化；HEAD `b9c6972` 已推送、工作树干净（上游 `6fea330`） |
| 测试盲区 | ⚠️ 已补场景可达性/模态/任务接线/长时等非恒真与变异回归；仍缺 E2E 深逻辑（仅冒烟）、负载/soak 与真实 WebGL 性能数值基线 |

结论：工程底盘（类型、测试、构建）是健康的，问题集中在**功能正确性、资源管理、状态机、服务端安全**四层。

---

## 1. 问题总览（按严重度）

### P0 — 立即修（功能破坏 / 数据风险，均已验证）

| # | 问题 | 证据 | 影响 |
|---|---|---|---|
| P0-1 | **market 场景碰撞体从未注册给玩家**：`colliders[]` 构建了 10+ 个盒体但 `create()` 从不调用 `player.addCollider`（其余三场景均有） | `src/scenes/market.ts:38-49,108-187`；grep `addCollider` 仅 sipailou/huaiyuan/xiajian 命中 | 整个歌圩集市无阻挡：玩家穿越摊位、戏台、牌坊柱、小游戏设施。且 `scene-reachability.test.ts` 对 market 恒真通过（收集到的碰撞体恒为空），测试完全掩盖 |
| P0-2 | **账号面板/拍照模式不在模态封锁链中**：`handleConfirm`/`handleInteract` 只检查 dialog/pause/photo/folkGame，不含 account-panel；ESC（`togglePause`）也不检查已开模态 | `src/main.ts:302-310,556-561` | 账号面板打开时按 E 隔着模态"盲按"推进对话；对话/任务面板/暂停可相互叠加；P 键在输入框打字时仍可切拍照 |
| P0-3 | **键盘输入无焦点过滤、无 repeat 守卫**：`keydown` 直接 `keys.add` 且 E/Space/ESC/P 无 `e.repeat`、无 `document.activeElement` 判断 | `src/player/inputs.ts:74-87`（grep `repeat` 零命中） | 登录表单打 W/A/S/D 驱动角色移动+相机旋转；长按 ESC 以系统重复速率开合暂停；输入框内空格被 preventDefault |
| P0-4 | **服务端会话永不过期**：`UserByToken` 只按 `token_hash` 查询，忽略 `expires_at`（表里有列有索引）；`DeleteUserSessions` 是死代码 | `server/internal/store/store.go:133-137` | `TokenTTL`（720h）形同虚设；令牌泄露永久有效；过期会话行无限累积 |
| P0-5 | **云存档冲突检测 TOCTOU**：基线比较→二次读→写入是三个独立操作，无事务；时间戳 RFC3339 无小数秒，同秒写入字符串相同 | `server/internal/api/progress.go:47-58`、`store.go:82,127` | 双设备并发保存静默丢更新——恰是该机制要防的场景；高频存档下时间戳碰撞几乎必然 |
| P0-6 | **仓库内存在真实数据库文件**：`server/server/data/roaming.db{,-wal,-shm}`（164KB WAL）。根因：默认 `DB_PATH` 相对路径 + README 指引 `cd server && go run` 落错目录；`.gitignore` 的 `server/*.db` 匹配不到嵌套路径，且无 `.db-wal/-shm` 模式 | `server/server/data/` 实测存在 | 一旦 `git add -A` 即泄露全部用户数据（密码哈希、令牌哈希、存档）；`.dockerignore` 只挡 `server/data`，同样漏掉嵌套路径 |

### P1 — 本迭代修（正确性缺陷，用户可感知）

| # | 问题 | 证据 |
|---|---|---|
| P1-1 | **huaiyuan 三处资源泄漏**：`waterGeo`（:297）不入 `builtGeos` 不单独 dispose；支巷摊 `snackStallGeo()`（:267）未登记；婆婆摊（:351）几何+全新材质双泄漏。每次进出怀远泄漏一份 GPU buffer | `src/scenes/huaiyuan.ts:132-147,267,297,351` |
| P1-2 | **xiajian 水面"起伏"方向错误**：对 `rotation.x=-π/2` 的面片 `pos.setY()`，局部 Y 映射后垂直分量为零 → 实际是水平抖动，注释意图未实现。正确写法见 huaiyuan:124 的 `setZ` | `src/scenes/xiajian.ts:158-165` |
| P1-3 | **交互半径口径分叉**：`nearest(x,z,2.6)` 在 main 硬编码，defs 声明 radius>2.6 的点（raft 3.2、stage 2.8、folkgame 3.0、checkin-gate 3.0）实际只按 2.6 生效；可达性测试却按 `d.radius` 全半径搜索 → 测试过而运行时无反应 | `src/main.ts:272,317`、`src/interactions/registry.ts:40-49`、`tests/scene-reachability.test.ts:120-133` |
| P1-4 | **离筏传送可锁死**：`leaveRaft` 沿法线外推 5.0 不校验落点；急弯处可能落入相邻河段水盒，而碰撞解算对"起点已在盒内"永久判碰（项目自身已文档化该锁死特性） | `src/scenes/xiajian.ts:225-236`、`src/player/player.ts:14-46` |
| P1-5 | **服务端无请求体大小限制**：`decodeBody` 无 `http.MaxBytesReader`；progress 的 1MB 检查在解码之后 | `server/internal/api/api.go:151-156`、`progress.go:41` |
| P1-6 | **限速器反代后失效**：只认 `RemoteAddr`，经 Caddy 后所有用户共享一个 IP 计数（10 次/分钟误伤）；且仅覆盖 register/login | `server/internal/api/api.go:139-145,69-71` |
| P1-7 | **docker-compose 8080 绑 0.0.0.0**：绕过 Caddy 直连明文 HTTP，密码可被截获 | `docker-compose.yml:8` |
| P1-8 | **Dockerfile `golang:1.27-alpine` 疑似不存在 tag**（当前最新 1.23/1.24 世代），`go.mod` 同写 1.27.1 → `docker compose up --build` 可能直接失败（待实测） | `Dockerfile:15`、`server/go.mod:3` |
| P1-9 | **`updateOnRaft` 永远返回 false**：签名与注释承诺"到达终点"，函数体硬编码 `return false`，调用方也不消费 → 死接口误导 | `src/player/player.ts:144-162` |
| P1-10 | **竹林用 `Math.random()`**：破坏确定性（每次进场景布局不同）且无河道/建筑避让，可能压河道；同文件其他撒点均用固定种子 LCG | `src/scenes/xiajian.ts:374-376` |
| P1-11 | **questPanel 用 innerHTML 插值任务文案**：当前静态数据无风险，但文件头明言"待文化顾问整体替换"——替换即成注入面 | `src/ui/questPanel.ts:31` |

### P2 — 重构窗口（架构 / 性能）

| # | 问题 | 证据 / 收益 |
|---|---|---|
| P2-1 | **四场景骨架高度重复 + 资源释放不一致**：`buildLighting`/NPC 摆放/云漂移/dispose 样板四份同构手写；P1-1、P0-1 正是手写不一致的根因。→ 抽 `SceneBase` + 统一资源登记器（geo/material/instanced 登记即释放），顺带消灭 buildSkyDome 材质泄漏（assets.ts:218）与 huaiyuan userData 材质缓存（:220-229） | 从根上杜绝"漏登记"类泄漏 |
| P2-2 | **交互 handler 策略层是死代码**：`registerHandler`/`InteractContext`/`trigger` 全仓无调用方，实际分发在 `main.ts` 的 `def.kind` switch，且参数类型放宽绕过 `InteractKind` 联合类型。`InteractDef.once` 字段同样全链路无消费 | `src/interactions/registry.ts:16,27-29,53-56`、`src/main.ts:323-399`、`src/core/types.ts:31-32` |
| P2-3 | **UIRegistry 模块注册机制死代码**：`modules` 数组无 `add()` 调用方，`hideMenu` 的循环空转；HUD/dialog 残留状态靠 main 手动管理 | `src/ui/registry.ts:15,29-31,43-51` |
| P2-4 | **Draw Call 优化**：松树 4 Mesh/棵 × 17 棵 ≈ 60+ draws（应 InstancedMesh 2 draws 覆盖）；商铺散件（招牌/窗/灯笼/门）未并入合并体，每店 4-5 draws × 17 店 ≈ 70+ draws。合计可减 100+ draws | `src/core/assets.ts:313-328`、`sipailou.ts:226-251`、`huaiyuan.ts:232-257` |
| P2-5 | **水面动画每帧无条件重算+上传**（含玩家离河很远时）；`pathLength()` 每帧重算可缓存；低画质档 `quality` 参数传入但四场景零使用（唯一效果是 pixelRatio） | `huaiyuan.ts:119-126`、`xiajian.ts:158-165,176-177`、`sceneManager.ts:26,117` |
| P2-6 | **`preserveDrawingBuffer: true` 常开**：阻止浏览器交换缓冲优化全程拖累合成；若仅截图需要应临时开关 | `src/core/renderer.ts:17` |
| P2-7 | **HUD 每帧全量重建 innerHTML**：任务线内容实际只在事件时变化 | `src/ui/hud.ts:60-92`、`src/main.ts:270-272` |
| P2-8 | **每帧分配**：`OrbitCamera.update` 每帧 `new THREE.Vector3()`；行走摆臂用 wall-clock（暂停后相位跳变） | `src/player/camera.ts:26-33`、`player.ts:104-108` |
| P2-9 | **场景 id 双轨制**：`SceneModule.id` 是中文标题（'下枧河'），`QUESTS` 键是英文（xiajian），`buildScene` switch 用英文——改名其一即静默断链 | `xiajian.ts:105`、`main.ts:262-264,529-536` |

### P3 — 清理（低危 / 观感 / 文档）

- huaiyuan 灯笼 InstancedMesh count=12 只填 8 个（:208-215）；蒸笼装饰悬浮、石阶超出碰撞体（后两项观感微调已修，见文末）
- sipailou 牌楼注释称门洞宽 4、实际开口 16，匾额悬空无承接——需产品口径确认（:141-177）；两条路面同高 Z-fighting（:129-135）
- 水面纹理 offset.y 无限递减，长时游玩浮点精度下降（`assets.ts:103-106`，取模回绕即可）
- AudioFX 与 AmbientMusic 各建一个 AudioContext，可共享（`audio.ts:28,129`）
- 死代码：`collidersOf` getter、`camera3`/`camera3d` 同义重复、`transitionMs` 无实现、`splitEnv` 死代码、`C.sky` 未用
- 四场景无世界边界碰撞，玩家可走出地面悬空（靠雾遮蔽，可接受但建议加边界）
- 服务端：错误响应无机器可读 `code`；409 响应体形状与 200 不一致；`UserByToken` 每次返回 `password_hash` 不必要流转；`DELETE /account` 无再认证（令牌被盗即可不可逆销号）；`SetMaxOpenConns(1)` 使 WAL 读也串行化；Caddyfile 无安全头/HSTS
- 魔法数字：交互半径 2.6 三处硬编码、`PLAYER_RADIUS` 在测试中复制、走廊宽 ±4.3/±4.8 三处耦合常数

---

## 2. 测试覆盖评估

**现状**：74 用例全绿，但全部针对纯函数（合并/碰撞判定/任务状态机/触控向量/路径）。

**缺口矩阵**：

| 层 | 已覆盖 | 未覆盖（高价值） |
|---|---|---|
| 前端纯函数 | mergeProgress、quests 引擎、collision 解算、folkgame 判定、touch 向量、xiajian 路径 | — |
| 场景构建 | reachability（mock 碰撞体） | **market 碰撞注册（P0-1 因此漏网）**、dispose 后资源归零、几何/材质登记完整性 |
| 输入/UI | 无 | 模态互斥状态机（ESC/账号面板/拍照）、焦点过滤、repeat 守卫、DOM 渲染 |
| 服务端 | auth CRUD、进度流、限速计数 | **会话过期（P0-4 因此漏网）**、冲突原子性、CORS、静态托管路径穿越、请求体上限、panic 恢复 |
| 工程 | — | 无 git、无 CI、无 lint/format、无覆盖率度量 |

**关键教训**：P0-1 与 P0-4 都是"测试恒真通过"掩盖的缺陷——mock 数据流与真实数据流分叉。修复时必须让测试消费与生产相同的注册路径（场景测试应断言"碰撞体数 > 0"，服务端测试应断言"过期令牌被拒"）。

---

## 3. 分阶段实施计划

> **进度（2026-12-21）**：阶段 0 与阶段 1 已完成并通过全量验证（前端 83 测试 / 服务端 go test 全绿 / tsc 零错误 / 构建通过）。
> 阶段 1 实际修复清单：P0-1~P0-5 全部，另附带 P1-5（请求体上限，随 P0-5 一并落地）。
> P1-8（golang:1.27-alpine）经核实为**误报**——该 tag 真实存在（Go 1.27 已发布，本地工具链 1.27.1），Dockerfile 无需修改。

### 阶段 0：工程止血（半天）✅ 已完成

1. `git init` + 首次提交（**先**把 `server/server/data/` 删除并补 `.gitignore`：`*.db*`、`server/**/data/`；补 `.dockerignore` 对应条目）——P0-6
2. 验证 `golang:1.27-alpine` tag 是否存在；不存在则 Dockerfile/go.mod 降到真实可用版本（如 1.23/1.24）——P1-8
3. 加最小 CI（GitHub Actions：`npm ci && npx tsc --noEmit && npx vitest run && cd server && go test ./...`）

**验收**：`git status` 干净；CI 绿。

### 阶段 1：P0 修复（1-2 天）✅ 已完成

按依赖排序：

1. **P0-1 market 碰撞**：`create()` 末尾补 `for (const c of this.colliders) ctx.player.addCollider(c)`（对齐其余三场景）；`scene-reachability.test.ts` 增加断言：每个场景注册碰撞体数 > 0（防同类漏网复发）
2. **P0-2 模态栈**：引入统一模态管理（最小实现：`main.ts` 维护打开模态集合，`handleConfirm`/`togglePause`/`handleInteract` 查集合；账号面板加入封锁链与 PhotoMode 隐藏列表）
3. **P0-3 输入守卫**：`keydown` 开头加 `if (e.repeat) return`（对 E/Space/ESC/P）；`document.activeElement` 为 input/textarea 时跳过游戏键与 preventDefault
4. **P0-4 会话过期**：`UserByToken` 加 `AND s.expires_at > ?`；加启动时/定期清理 `DELETE FROM sessions WHERE expires_at < now`；补测试"过期令牌返回 401"
5. **P0-5 冲突原子化**：进度表加 INTEGER `version` 列（或改 `UPDATE ... WHERE user_id=? AND updated_at=?` + `RowsAffected==0 → 409`），单条 SQL 完成比较+写入；补并发测试
6. **P0-6 已并入阶段 0**

**验收**：新增回归测试全绿；手动走查：集市撞墙、账号面板按 E 无反应、表单打字角色不动、过期令牌 401、双设备并发保存不丢。

### 阶段 2：P1 修复（2-3 天）✅ 已完成（2026-12-22）

1. 资源泄漏三处（P1-1）：`waterGeo` 入 `builtGeos`；两处摊几何/材质登记 ✅（支巷摊几何登记 + 婆婆摊复用共享几何与缓存材质）
2. 水面动画 `setY→setZ`（P1-2）✅（局部 +Z 映射世界 +Y，与怀远一致）
3. 交互半径统一（P1-3）✅：`nearest` 以 `def.radius` 为准（cap 参数仅安全上限），main 去掉 2.6 钳制
4. 离筏传送安全检查（P1-4）✅：`raftExitPoint` 沿法线外推找安全点（4→12 步），无解则提示并靠回码头；新增回归测试（全航线采样 + 旧逻辑坑位断言）
5. 服务端：P1-5 已随 P0-5 落地；P1-6 ✅ `TRUSTED_PROXIES` 配置 + `clientIP` 仅信可信代理的 XFF（最左非私有 IP）+ progress 按用户 120 次/分钟限速；P1-7 ✅ compose 绑 `127.0.0.1:8080:8080`，Caddyfile/compose 注释说明
6. `updateOnRaft` ✅ 返回真实到达状态（新增 `arrived` 入参，靠岸后横向输入冻结）；P1-10 ✅ `bambooScatter` 固定种子 LCG + 避让河道/结构盒（新增回归测试）；P1-11 ✅ questPanel 全 DOM API

**验收（已实测）**：前端 `tsc --noEmit` 零错误 + 13 文件 / 87 用例全绿（新增 4 项回归）；服务端 `go build` + `go vet` + `go test ./...` 全绿。

### 阶段 3：架构重构（3-5 天，可并行）✅ 已完成（commit 14cf7bb）

1. **SceneBase + 资源登记器**（P2-1）✅：`src/core/sceneBase.ts` 新增公共基类——资源登记即释放（`registerGeo`/`registerInstanced`/`registerOwnedMat` 统一 `dispose`）、碰撞收集（`player.addCollider` 集中清理）、公共 `update` 动画（云漂移/NPC 待机呼吸/水面顶点流动，错相位）、`dispose` 模板、`SceneEnv` 参数化灯光/雾/云。四场景（sipailou/huaiyuan/xiajian/market）全部继承，消灭 M1/M2 泄漏与四份样板
2. **交互分发收编**（P2-2）✅：选择「迁入 registry」路线。`InteractionRegistry` 成为唯一分发点——场景在 `create` 期 `bindStrategy` 注入策略集（`src/interactions/strategies.ts`），handler 产出 `InteractResult` 交回 `main` 执行模态/进度/存档；`main` 不再持有交互 switch；`InteractDef.once` 在 `nearest`/`trigger` 消费（已触发点位不再命中）
3. **UIRegistry 清理**（P2-3）✅：删除死模块机制（`modules` 数组 + `add/show/hide/showMenu` 从未被任何控制器调用），各 UI 模块直接持有根元素
4. **Draw Call 合并**（P2-4）✅：松树实例化 `buildPineTreeInstances`（每场景 4×N Mesh → 2 个 InstancedMesh）；怀远柱廊/灯笼/摊贩改用全局材质缓存 `sharedMaterial`（消灭 `userData` 材质泄漏）；商铺散件并入 `buildMergedBoxGeometry`
5. **每帧开销**（P2-5~P2-8）✅：相机偏移向量复用（每帧零分配）、HUD 内容签名脏检查（无变化跳过 DOM 重建）、`preserveDrawingBuffer` 关闭（拍照模式仅 UI 提示不抓像素）、xiajian 航线长度模块级缓存；水面顶点动画 `quality` 门控（低画质跳过）+ 草簇/河岸卵石 `density` 降密度参数
6. **场景 id 统一**（P2-9）✅：`SceneModule` 拆分 `sceneKey`（稳定英文 id，QUESTS/音频 profile/存档键引用）与 `title`（中文展示），加载文案改用 `title`

**验收（已实测）**：前端 `tsc --noEmit` 零错误 + 13 文件 / 91 用例全绿（新增 4 项 dispose 零残留回归）；构建体积 573 KB → 575.5 KB（gzip 153→155 KB，+0.4%，架构收益远大于体积）；新增 dispose 零残留测试钉死「切场景零残留」。

### 阶段 4：P3 清理 + 测试补强（持续）✅ 已完成（2026-12-22）

**P3 清理**：
- huaiyuan 灯笼 InstancedMesh count 12→8（消灭 4 个空实例）✅
- 水面纹理 offset 取模回绕（`tickWaterFlow` 防长时游玩浮点精度下降）✅
- 死代码清理：`camera3` 重复 getter、`transitionMs` 无实现字段、`C.sky` 未用（`collidersOf`/`splitEnv` 此前已不存在）✅
- AudioContext 共享：`AudioFX` 与 `AmbientMusic` 复用同一 `sharedAudioCtx()`（消灭双上下文开销）✅
- 牌楼门洞注释修正（墙段 sz=9 → 门洞宽 7 非 4）+ 匾额悬挑托架（消灭悬空）✅
- 石阶/蒸笼悬浮观感项已微调：石阶改由 `shopGeoParts` 返回独立碰撞盒与可见几何同源登记；蒸汽圆柱底面贴合蒸笼顶（`y=1.875`）；世界边界改为四面硬碰撞体 + 软钳制兜底

**测试补强**：
- 场景 dispose 资源归零：4 项回归（阶段 3 已落地）✅
- 模态状态机 + 输入守卫：`tests/modal-input.test.ts` 5 项（阶段 1 已落地）✅
- 服务端会话过期：store 层 `TestSessionExpiry` + API 层 `TestExpiredTokenAPI`（401）✅
- 服务端 CORS/静态托管/路径穿越：`TestCORSHeaders`、`TestStaticServingAndFallback`、`TestStaticPathTraversal`（`..` 穿越不泄露静态目录外文件）✅
- `HandleStatic` 加固：join 前 `filepath.Clean` + 前缀校验（双保险防穿越）✅

**文化合规**：`docs/cultural-review.md` 补第 5 条——questPanel 已 DOM API 化（P1-11），替换文案无注入面；新增展示组件须沿用 DOM API。

**验收（已实测）**：前端 `tsc --noEmit` 零错误 + 13 文件 / 91 用例全绿；服务端 `go build` + `go vet` + `go test ./...` 全绿（新增 4 项 API 回归）。

### 阶段 5：交互链路收编 + 任务链路可测（2026-12-23）✅ 已完成

问题：策略层只产出 `InteractResult`，「结果 → 进度 → 任务」仍在 `main.ts` 的 switch 里，单测触及不到；打卡分支因此漏掉 `checkin` 上报（`longji-tour` 第 4 步必然卡死）。同时 `npc-terraces` / `stage_longji` 数据缺失时策略返回 `undefined`，交互点静默无反应。

1. `src/interactions/dispatch.ts`：`dispatchInteractResult(result, env)` 成为生产与单测共用的唯一执行入口；宿主只提供模态与副作用（`InteractEnvironment`），main 的 switch 删除 ✅
2. 打卡补齐 `checkin` 步骤上报；小游戏失败走独立 `onFolkGameFailed`，不写进度 ✅
3. `tests/quest-wiring.test.ts`（4 项）：真实场景实例 → 真实策略 → dispatch → 任务推进；含「每条任务线每步都有生产路径可达的交互点与数据」扫描（talk/collect/checkin/folkgame/perform/song）。变异验证：删打卡上报、改 DIALOGS 键名，用例均变红 ✅
4. 模态判定统一：主循环与 `handleConfirm` 共用 `anyModalOpen()`（任务面板/账号面板打开时零位移，实测）；暂停时冻结 `manager.update`（竹筏/NPC/云不再漂移）✅
5. 死代码清理：`registerHandler`、`getPlayerColliders`、`PauseController.yieldToQuest`、`isPauseBlocking` ✅
6. CI：`go vet` 原先跑在仓库根（无 go.mod）必失败；改 `working-directory: server` 并补 `go build ./...` ✅
7. 服务端 `http.Server` 补 `ReadTimeout/WriteTimeout/IdleTimeout`（原仅 `ReadHeaderTimeout`）✅
8. 文档：README 场景表/印记总数 6→7、文化审核清单、MANUAL_CHECKLIST 新增 WP3（龙胜梯田）专项 ✅

### 阶段 6：限流持久化（WP4-1，2026-12-24）✅ 已完成

问题：`rateLimiter` 为进程内 map，重启清零；部署指南 WP4 要求 SQLite 持久化限流（重启不丢），且 C12 无新增依赖。
1. `store.go`：`migrate()` 初版增 `rate_limits` 固定窗口表；后续改为滑动日志窗口 `rate_hits(id, bucket, key, ts)`（自增 `id` 主键，同毫秒请求各自计数——复合主键 `(bucket,key,ts)` + `INSERT OR IGNORE` 会把同毫秒命中合并导致限流被绕过，已修复并加迁移；事务内清理旧命中 + 计数 + 插入本次，超限回滚），`AllowRateLimit` 与 `DeleteRateLimitsBefore`（GC）语义不变。`SetMaxOpenConns(1)` 保证单写者串行化。
2. `api.go`：`rateLimiter` 改为 SQLite 持久化滑动日志窗口（bucket `auth` 10/分钟/IP、`progress` 120/分钟/用户、`delete` 5/分钟/用户），GC 每窗口删窗口前记录；后端错误 fail-open 并记日志（限流为滥用防护，非认证）。滑动日志消除了固定窗口边界 2× 突发（后续阶段落地，见 `docs/deployment.md` §1）。
3. 测试：`TestRateLimiterPersistsAcrossRestart`（重启计数保留、bucket/key 隔离）、`TestRateLimiterWindowResets`（2 秒窗口边界重置）、`TestRateLimitPersistsAcrossRestartAPI`（桶满后 429 → 重启仍 429）。注册含 scrypt、耗时且可能跨 1 秒窗口，避免用真实注册填桶，改为直接 `allow` 桶满再走接口。
4. 文档：`docs/deployment.md` 阶段 1 改为「已落实」+ 桶/GC/fail-open 说明；`server/README.md` 安全清单同步。
5. 质量缩放补齐：`src/scenes/market.ts` `buildLanterns` 由 `registerInstanced` 改为 `registerQualityDensity`，低画质下市集灯笼 14→7，与四场景一致（quality 真降载补齐市集缺口）。

**验收（已实测）**：`cd server && go vet ./...` + `go test ./...` 全绿（api 8.9s，含新 3 项）；`gofmt -l .` 无输出。

**验收（已实测）**：`tsc --noEmit` 零错误；前端 19 文件 / 146 用例全绿；服务端 `go vet` + `go build` + `go test ./...` 全绿；`vite build` 通过；浏览器实测 longji：阿姐对话推进 `questSteps['longji-tour']=1` 并落盘、舞台对答三选项、观景台打卡写入 `checkin-terrace`、任务面板打开时按 A 零位移；`[perf] longji · drawCalls=26`，场景往返后 drawCalls/triangles 不增长。

### 阶段 7：剩余 P3 清理 + 测试最后缺口（2026-12-24）✅ 已完成

1. P2-8 残留（行走摆臂用 wall-clock）：`src/player/player.ts` 摆臂/呼吸/筏面轻晃改由实例累积 `animT` 驱动（`update`/`updateOnRaft` 累加 `dt`）；模态/暂停期不调用 `update` → 相位冻结，恢复后连续，不再因 `performance.now()` 跳变。
2. P3 魔法数字：`src/scenes/huaiyuan.ts` 商铺/柱廊耦合常数集中为 `ARCADE_COL_X`/`SHOP_HX`/`SHOP_HZ`/`SHOP_FRONT_X`；碰撞体（hx=4.3, hz=4.8）与打卡站位（x=±4.8）同源，杜绝改一处漏一处。
3. 测试缺口：`TestPanicRecovery`（`mux` 注入 panic handler → Handler recover 兜底 500 JSON，不崩、不泄露堆栈）。
4. 复核无需改动：sipailou 两条路面已 y 错开 0.004（-0.012/-0.008）防 Z-fighting；`PLAYER_RADIUS` 仅在测试注释中说明、无代码复制；Caddyfile 已有 HSTS/X-Content-Type-Options/X-Frame-Options/Referrer-Policy；`UserByToken` 只选 id/username/created_at；409 携带 `code`+`serverData`；`DELETE /account` 再认证已落地。
5. `SetMaxOpenConns(1)` 保留：单实例小服务 + WAL + busy_timeout(5s)，单写者消除 SQLITE_BUSY 竞争；改多连接收益低且引入 busy 重试复杂度（决策写入风险表）。

**验收（已实测）**：前端 `tsc --noEmit` 零错误 + 21 文件 / 165 用例全绿；`vite build` 通过；服务端 `gofmt -l .` 无输出 + `go vet ./...` + `go test ./...` 全绿（含新 `TestPanicRecovery`）。

### 阶段 8：演进优化（2026-12-25）✅ 已完成

1. **health 探活覆盖数据库**：新增 `store.Ping()`；`/api/v1/health` 数据库不可达返回 503（`status=degraded`），Docker HEALTHCHECK/编排层可摘除故障实例；新增 `TestHealthDegradesWhenStoreDown`（store 关闭后断言 503）。
2. **CI 加 gofmt 门禁**：`server` job 增 `gofmt -l .` 检查（本地已遵守但 CI 从不拦截，格式回归会悄悄进来）。
3. **Caddyfile 增加 CSP**：`script-src 'self'`（无内联脚本/eval）、`object-src 'none'`、`frame-ancestors 'none'`、`connect-src 'self'`（生产同源 API），注释说明跨域 `VITE_API_BASE` 需扩 `connect-src`。
4. **迁移清理废弃表**：`migrate()` 增 `DROP TABLE IF EXISTS rate_limits`（固定窗口遗留表不再滞留库内）；`docs/deployment.md` 限流表同步 `rate_hits`。
5. **E2E 扩到五场景**：`scripts/e2e-smoke.mjs` 增循环进入 huaiyuan/xiajian/market/longji 并返回主菜单（场景切换/dispose 实机冒烟）。
6. **安全头下沉 + E2E 跑真实部署面**（阶段 8 续）：nosniff/X-Frame-Options/Referrer-Policy/CSP 移入 Go `Handler()`（直连 127.0.0.1:8080 不经 Caddy 同样生效；Caddy 的 header 指令覆盖同值，HSTS 仍由 Caddy 下发）；E2E 默认 `go build` 临时二进制托管 `dist/`（`E2E_TARGET=go|vite` 可选），断言响应头 + CDP `Security.securityPolicyViolation` 整轮零违规；回退 `vite preview`。测试 `TestSecurityHeaders`。

7. **E2E 进 CI**（阶段 8 续）：`.github/workflows/ci.yml` 增 `e2e` job（setup-node + setup-go + `npx vite build` + `E2E_TARGET=go npm run test:e2e`）——GitHub-hosted runner 预装 Chrome（`/usr/bin/google-chrome`，零新增依赖），CI 环境下浏览器加 `--no-sandbox`。此前「CI 无浏览器」的判断不成立，README/脚本头同步修正。

**验收（已实测）**：服务端 `gofmt -l .` 无输出 + `go vet ./...` + `go test -count=1 ./...` 全绿（含 `TestHealthDegradesWhenStoreDown`、`TestSecurityHeaders`、`TestOpenMigratesLegacyRateHits`）；前端 `tsc --noEmit` 零错误 + vitest 全绿 + `vite build` 通过；`CI=1 E2E_TARGET=go npm run test:e2e`（模拟 CI 环境）五场景进出、零控制台异常、零 CSP 违规；workflow YAML 经 js-yaml 解析通过。

### 阶段 9：P3 残留收尾（2026-12-25）✅ 已完成

P3 清单逐项复核：多数项已在前序阶段落地（灯笼 count=8 填满、水面 offset 回绕、共享 AudioContext、世界边界、交互半径走 `def.radius`、走廊常数集中、路面 Z-fighting 错开、匾额托架、409/注销再认证/`UserByToken`/Caddy 安全头）。本轮补齐仍存的 4 处残留：

1. **删 `splitEnv` 死代码**：`config.go` 中零调用方（`corsOrigins`/`parseProxies` 各自内联 split），整函数删除。
2. **错误响应补机器可读 `code`**：panic 500 → `code=internal`、health 503 → `code=db_unavailable`（其余错误路径已有 `code`）；`TestPanicRecovery`、`TestHealthDegradesWhenStoreDown` 增断言。
3. **`PLAYER_RADIUS` 单一来源**：`player.ts` 导出，`xiajian.ts` 与 `player-bounds`/`scene-reachability`/`xiajian-path` 三个测试改 import，删除 6 处 `0.45` 复制（`collision.test.ts` 的 `1.45` 是显式期望值，保留）。
4. **四牌楼门洞注释对齐几何**：注释原称「门洞宽 7」，实际几何为每侧一段长 9 的墙、中心 ±12.5 → 视觉开口 16、碰撞体间隙 15.6（`sipailou.ts`），按实测改写注释（几何未动）。

**验收（已实测）**：服务端 `gofmt -l .` 无输出 + `go vet ./...` + `go build ./...` + `go test -count=1 ./...` 全绿；前端 `npx tsc --noEmit` 零错误 + `npx vitest run` 全绿 + `npx vite build` 通过；`CI=1 E2E_TARGET=go npm run test:e2e` 零控制台异常、零 CSP 违规。

---

## 4. 风险与决策点

| 决策 | 建议 | 理由 |
|---|---|---|
| 交互半径口径 | 以 `def.radius` 为准，`nearest` 去掉调用方半径参数 | 数据归场景所有，main 不该钳制；测试已按 def.radius 写 |
| 交互 handler 层 | 迁入 registry（已落地，阶段 5） | 现为 `dispatchInteractResult` 生产/测试唯一入口、`strategies.ts` 数据驱动，README 承诺成立；"当前实现与文档不符"失效 |
| 冲突检测 | version 整数列 | 时间戳字符串比较在同秒内必碰撞，是 P0-5 的放大器；整数单调递增无此问题 |
| 会话过期 | 查询时过滤 + 惰性清理 | 定期任务对单文件 SQLite 小服务属过度设计；查询过滤已堵住安全洞 |
| 低画质档 | 让 `quality` 真正降载（已落地，阶段 6/7：密度/DPR 缩放）或删除参数 | `registerQualityDensity`/`applyDensity`/`scaleFor` + renderer DPR 封 1.5 已生效（market 灯笼 14→7）；"假开关"描述失效 |
| go 1.27 | 先实测 tag 存在性再决定（已解：P1-8 误报） | `golang:1.27-alpine` 存在，本地 1.27.1，Dockerfile 无需修改；"部署阻断"未发生 |
| 服务端 SQLite 连接数 | 保留 `SetMaxOpenConns(1)` | 单实例小服务；单写者消除 SQLITE_BUSY 竞争，WAL 读并发收益低 |

---

## 5. 不在本计划范围

- 玩法扩展（新场景/新任务线）——架构已支持（SceneModule + 数据驱动任务），按 README 扩展流程走即可
- 文化文本考据——已有 `docs/cultural-review.md` 独立流程
- 美术资产（缩略图贴图、水面反射）——README 已列为后续扩展，非缺陷