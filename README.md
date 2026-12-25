# 漫游宜州

低多边形网页城市漫游游戏。受广西宜州真实文化启发的**游戏化创作**，不是官方地图或测绘产品；场景为低模手工搭建，比例与布局为游戏性做过压缩。

## 快速开始

```bash
# 仅游戏（离线本地模式，无需后端）
npm install
npm run dev        # 开发服务器 http://localhost:5173
npm run build      # 类型检查 + 生产构建（输出 dist/）
npm test           # 单元测试（任务/碰撞/民俗/人形/摇杆/云合并）
npm run test:e2e   # 可选：真实浏览器端到端冒烟（需本机 Chromium/Edge，零新增依赖）
```

`test:e2e` 经 CDP 驱动本机 Edge/Chrome 运行 `scripts/e2e-smoke.mjs`（覆盖主菜单、五场景进入/返回、模态互斥、输入守卫、实机移动与零异常）。默认跑在**真实部署面**：Go 服务托管 `dist/`（`go build` 临时二进制），断言 nosniff/X-Frame-Options/CSP 响应头且整轮零 CSP 违规；无 go 工具链或 `dist/` 未构建时回退 `vite preview`。不进 `npm test`（不拖慢单测），但**已进 CI**：`.github/workflows/ci.yml` 的 `e2e` job 在 GitHub runner 上跑（预装 Chrome、`E2E_TARGET=go`）。未自动找到浏览器时可用 `EDGE_PATH` / `CHROME_PATH` 指定，端口冲突设 `E2E_PORT` / `E2E_GO_PORT` / `E2E_VITE_PORT`，`E2E_TARGET=go|vite` 可强制目标。

带账号云存档（需后端）：

```bash
cd server && go run ./cmd/server   # 账号服务 127.0.0.1:8080（SQLite）
```

要求：支持 WebGL 的现代浏览器（Chrome / Edge / Safari）。WebGL 不可用时页面显示友好提示。

## 操作

| 平台 | 操作 |
|---|---|
| 桌面 | WASD / 方向键移动；鼠标拖动旋转视角；滚轮缩放；**E** 交互；**Esc** 菜单；**P** 拍照模式 |
| 移动端 | 左下虚拟摇杆移动；右侧拖动视角；靠近交互点时出现交互按钮 |

## 场景

| 场景 | 内容 | 任务 |
|---|---|---|
| 四牌楼老城（阶段 1 已完成） | 十字路口四牌楼（四向门洞可穿行）、老街商铺、3 名 NPC、彩调锣鼓点、会仙山/龙江远景 | 四门寻声 |
| 怀远古镇（阶段 2 已完成） | 骑楼柱廊（可穿行）、9 栋骑楼商铺、支巷院落、古码头、彩调小舞台、3 个小吃摊、豆腐圆婆婆 | 怀远寻味 |
| 下枧河（阶段 3 已完成） | 弯曲河道（水域禁入）、喀斯特峰林、竹林（InstancedMesh）、竹筏载具、流河寨、对歌台 | 寻找三段山歌 |
| 歌圩集市（阶段 4 已完成） | 环形市集（10 摊合并几何）、中心彩调小戏台、南面牌坊、灯笼圈（InstancedMesh）、2 名 NPC、绣球架/扁担架/织锦架三款民俗小游戏（folkgame 交互） | 圩日集市的鼓点 |
| 龙胜梯田（WP3 示例场景） | 谷地吊脚楼寨子（4 栋，碰撞与外观对齐）、寨头彩调舞台、梯田观景台、谷外环形梯田台地（8 级）、梯田阿姐 | 梯田四季行（跨场景） |

主菜单支持：场景入口、声音开关、画质开关（低/高）、清空进度。**主菜单总进度印记**：展示全部任务线完成度（总印记 X/7）与各线状态（✔ 完成 / ▸ 进行中 + 当前步提示）。进度自动保存到 localStorage（key：`roaming-yizhou/progress/v1`）。

### 跨场景任务线（阶段 4.5/4.6 已完成）

「宜州一日」：`wander-day`，四步各固定在一个场景（集市对话 → 怀远看戏 → 下枧对歌 → 四牌楼收尾）。
「四季歌圩」：`four-seasons`，六步（集市卖货郎 → 春·绣球小游戏 → 夏·下枧山歌 → 秋·怀远彩调 → 冬·四牌楼锣鼓 → 收官·集市织锦小游戏）。两条线可同时活动、并发收官。实现要点：

- 引擎（`interactions/quests.ts`）步骤声明可选 `scene`，`report()` 带 `sceneId` 参数——不匹配场景的事件不推进；引擎纯数据驱动，旧任务无 `scene` 字段不受影响（存档兼容）
- 总装（`main.ts`）`afterDialog` 遍历所有任务线上报，检测本次事件收官的线（`wasCompleted` 快照）逐条报喜；HUD（`setQuestLines`）并列显示全部活动线，当前场景任务优先，跨场景步不在本场景时提示「此步在「XX」」；任务面板列出全部活动线及步骤进度（▸ 当前步）。触屏窄屏 HUD 只显示首条线并提示打开任务面板查看全部。

## 代码结构

```
src/
  core/         渲染器、场景管理、进度持久化、WebAudio 音效、共享几何/材质
  player/       玩家移动、圆柱碰撞解算（轴分离）、轨道相机、键鼠/摇杆输入
  scenes/       场景构建（每场景一个类：create/update/dispose 生命周期）
  interactions/ 交互注册表 + 任务引擎（数据驱动策略）
  ui/           主菜单、HUD、对话框、任务面板、暂停、拍照模式
  data/         场景配置、NPC 对话、任务数据（文化内容可替换接口）
  core/cloud.ts 账号会话 + 云存档客户端（合并策略纯函数，可测）
server/         Go 账号服务（SQLite）：auth / progress / 静态托管
tests/          关键状态变更的单元测试
```

设计要点：

- **碰撞与渲染分离**：玩家圆柱碰撞体 vs Box/Circle AABB，轴分离推回，不穿墙、不掉河（测试见 `tests/collision.test.ts`）。
- **静态建筑合并且按材质分组**：每栋商铺合并为一次 Draw Call（`core/assets.ts` 的 `buildMergedBoxGeometry`）。
- **场景切换零累积**：`SceneManager` 卸载时遍历场景图释放 geometry，材质走全局缓存复用。
- **竹筏载具**：`Player` 的 `boardRaft`/`leaveRaft`/`updateOnRaft` 状态 + 场景驱动航线（`scenes/xiajian.ts` 的 `pathPoint`），main 循环按 `player.isOnRaft` 路由移动输入；登筏点坐标动态跟随竹筏。
- **内容数据驱动**：NPC 对话（`src/data/npc.ts`）与任务（`src/data/quests.ts`）均为纯数据，民族服饰、非遗表演、山歌文本可整体替换供文化顾问审核。
- **移动端输入**：虚拟摇杆（死区/圆点比例）与视角拖拽灵敏度/俯仰限位参数集中在 `src/data/touch.ts`（`TOUCH_CFG`），摇杆向量与视角增量为纯函数（`tests/touch.test.ts` 覆盖）。
- **音效与环境音乐全部 WebAudio 实时合成**（振荡器 + 白噪声），不含任何外部音频文件，无版权风险；五场景各有氛围音色（街市鼓锣/水岸拨弦/河谷山歌/集市节庆鼓/梯田五声拨弦）。
- **无外部地图/模型服务**；所有几何体由基础图元手工构建。

## 账号与云存档（全栈可选）

- **每账号独立存档**：主菜单「登录 / 注册」打开账号面板；登录后进度异步推送云端，可跨设备继续。
- **离线降级**：未登录或后端不可达时，一切照旧走 localStorage，不阻塞游戏。
- **合并策略**：数组取并集、任务完成取「或」、步骤取更大值（`core/cloud.ts` 的 `mergeProgress`，`tests/cloud.test.ts` 覆盖）。
- 后端：Go + SQLite（`modernc.org/sqlite` 纯 Go 免 cgo），scrypt 密码哈希，令牌只存哈希；API 与部署见 `server/README.md`。
- 部署：`docker-compose.yml` 单容器（Go 托管前端 dist），`Caddyfile.example` 自动 HTTPS。

### 生产部署（Caddy + Docker Compose）

1. 将 `Caddyfile.example` 复制为 `Caddyfile`，把 `your-domain.com` 替换为实际域名（自动申请并续期 HTTPS 证书）；确认安全头（HSTS 等）符合站点要求后启动 Caddy。
2. `docker-compose.yml` 已把容器端口绑到 `127.0.0.1:8080`，仅本机可达；同源部署时 `CORS_ORIGINS=""`。
3. 核对 `TRUSTED_PROXIES`：宿主机 Caddy 反代到容器时，容器看到的直连方通常是 Docker 网桥网关，`compose` 默认填 `"172.16.0.0/12,127.0.0.1,::1"`。限流器只采信来自该列表的 `X-Forwarded-For`（从右向左跳过可信代理取真实客户端 IP），不可信直连一律按 `RemoteAddr` 限流，防伪造 XFF 绕过。若改用其他代理拓扑（如独立反代容器、多层 CDN），按实际直连 IP/CIDR 调整，直连无代理时留空。详见 `docs/deployment.md` §3。

## 文化素材替换机制

全部可替换文本集中在三个数据文件，结构字段与引擎逻辑完全解耦（替换时只改字符串，不动代码）：

| 文件 | 内容 |
|---|---|
| `src/data/npc.ts` | NPC 台词、舞台对答选项与回复、收集物名称与风味文案 |
| `src/data/quests.ts` | 7 条任务线的标题、步骤提示、奖励文案 |
| `src/data/scenes.ts` | 主菜单场景标题、副标题、简介 |

替换流程：顾问改上述字符串 → `npm test`（结构测试护航） → `npm run build` → `MANUAL_CHECKLIST.md` 走查对话与任务提示。
全部文本为游戏创作起草（非官方考据），标注于各文件头注释；对话、歌谣、小游戏规则均为简化泛化表达，替换后仍需人工复核与宜州地方史实的一致性。

## 性能说明

- 像素比上限 1.5；低画质档降为 1。
- 无实时阴影（低模场景以雾与光照替代）。
- 首版单场景 Draw Call 目标 < 150（合并几何体后实际更低）；进入场景约 2 秒后控制台输出 `[perf]` 自检行（drawCalls/triangles/mem）。
- 场景仅加载当前一个，切换时释放旧场景资源。

## 手动验证清单

见 `MANUAL_CHECKLIST.md`（含四门洞穿行、柱廊穿行、河道碰撞、localStorage 持久化、移动端操作等条目）。

## 已知首版限制

- 远景山体与水域为简化的低模意象，非精确地貌。
- NPC 模型为方块人形（已补齐手臂/五官；服装细节：头巾/斗笠/腰带/围裙/坎肩，发型四种、体型四类缩放，手持道具：竹篓（编织纹+提梁+豆腐圆子）/烟杆（余烟）/水葫芦（藤腰+高光）/挑担（横担双箩，卖货郎），仍每人物 1 Draw Call）。玩家同样支持服饰（草帽+坎肩+腰带，见 `PlayerLook` 可选字段），与 NPC 共用同一套服饰语言。
- 竹筏航线为固定折线（自动漂流），不做自由划桨物理。
- 水面起伏为顶点动画 + 程序化流动纹理（CanvasTexture 偏移，零外部资源），无实时反射；天空为三段顶点色渐变穹顶（地平线→中段→天顶，不受雾染，每场景 1 Draw Call）+ 公共低模云层（五场景 6 团云，缓慢漂移）。
- 歌圩集市的民俗小游戏为简化判定（位置接球 / 键序节奏 / 图案记忆三轮织纹）。织锦展示为「织机纹样带」：菱形织格依序点亮、复述阶段逐格织入、织错整排闪红；可玩参数集中在 `src/data/folkgame.ts`。非真实民俗竞技规则；全部文化文本为游戏化创作，集中存放于 `src/data/`，标注「待文化顾问审核」。

## 后续扩展

- 怀远古镇 / 下枧河 / 歌圩集市按同一 `SceneModule` 接口实现（`src/scenes/`），交互策略复用 `interactions/`；民俗小游戏判定集中在 `interactions/folkgame.ts`（纯函数），UI 覆盖层为 `ui/folkgame.ts`。
- 缩略图可替换为 `public/assets` 图片（菜单当前用 CSS 渐变占位）。
- 新增交互类型：在 `InteractKind`（`src/core/types.ts`）加枚举，并在 `makeInteractStrategy`（`src/interactions/strategies.ts`）为该 kind 注入策略——handler 产出 `InteractResult`，由 `dispatchInteractResult` 统一执行模态/进度/存档，不改场景代码。
- 文化文本审核：全部文化文本集中在 `src/data/`（场景文案、任务线文案、NPC/舞台/收集物对话、民俗小游戏参数），审核清单见 `docs/cultural-review.md`；替换只改字符串/参数，不动判定与引擎。