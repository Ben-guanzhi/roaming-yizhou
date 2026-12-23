# 文化文本审核清单（待文化顾问审核）

> 本清单用于文化顾问**逐条审核**本项目全部游戏化创作文本。所有文本均为**游戏创作
> 占位（非官方考据）**，审核通过后整体替换即可，不动逻辑代码。
>
> 判定逻辑、引擎逻辑不属于文化文本，不在此清单；涉及判定数值时，见「五」节对应的
> 数据文件，数值本身也是待审核的创作设计值。

## 一、场景文案（菜单入口与简介）

- 位置：`src/data/scenes.ts` → `SCENES`（五个场景的 `title` / `subtitle` / `desc`，以及 `thumb` 渐变占位）
- 说明：`thumb` 当前为 CSS 渐变占位，正式版可替换为 `public/assets` 图片（属美术扩展，非文化文本）。

## 二、任务线文案（任务标题 / 步骤提示 / 奖励）

- 位置：`src/data/quests.ts` → `QUESTS`（7 条任务线：
  - 单场景：`sipailou`「四门寻声」、`huaiyuan`「怀远寻味」、`xiajian`「寻找三段山歌」、`market`「圩日集市的鼓点」
  - 跨场景：`wander-day`「宜州一日」、`four-seasons`「四季歌圩」、`longji-tour`「梯田四季行」）
- 覆盖：每条任务的 `title`、`steps[]` 的 `hint`、`reward`；跨场景线的 `scenes` 覆盖声明。
- 说明：`questSummary()` 的汇总逻辑（主菜单「总印记」）不随文案改动，见 `src/data/quests.ts` 尾部。

## 三、NPC / 舞台 / 收集物对话文案

- 位置：`src/data/npc.ts` → `DIALOGS`（四牌楼、怀远、下枧河、歌圩集市、龙胜梯田的 sequence 与 options 对话；舞台对答 `stage_*`）
- REVIEW 标记：新增场景文案逐条锚定（`REVIEW:npc-terraces` / `REVIEW:stage_longji` / `REVIEW:longji-card` / `REVIEW:longji-tour`），由 `tests/cultural-review.test.ts` 校验，删标记即失败。
- 位置：`src/data/npc.ts` → `COLLECT_INFO`（小吃 / 歌词的展示名与风味文案）

## 四、民俗小游戏参数（可玩数值，创作设计值）

位置：`src/data/folkgame.ts`（判定逻辑仍为纯函数 `src/interactions/folkgame.ts`，数值直接引用本文件）。

| 参数 | 当前值 | 含义 |
|---|---|---|
| `TOSS_CFG.targetHits` | 3 | 绣球架接球需要命中数 |
| `TOSS_CFG.windowX` | 0.9 | 绣球接住判定窗口半宽（世界单位） |
| `RHYTHM_CFG.sequence` | `['A','S','D','F']` | 扁担架四拍键序 |
| `RHYTHM_CFG.windowMs` | 260 | 节奏判定窗口（毫秒） |
| `RHYTHM_CFG.beatMs` | 620 | 拍点间隔（毫秒） |
| `MEMORY_CFG.rounds` | `[3, 4, 5]` | 织锦三轮纹样长度（格数） |
| `MEMORY_CFG.colors` | 4 | 织锦四色线数 |
| `THREAD_COLORS` | `['#c94a3a','#d8a83a','#3a6a9a','#4a8a5a']` | 织锦四色线（可作审美调整） |

## 五、判定与逻辑（非文化文本，仅作对照）

- `src/interactions/folkgame.ts`：三款民俗小游戏的纯函数判定（`judgeTossHit` / `judgeRhythm` / `judgeMemory`），只消费本文件第四节的参数。
- `src/ui/folkgame.ts`：小游戏覆盖层 UI（桌面键 + 移动端按钮，`hit ≥ 52px`）。
- 任务对话触发在 `src/interactions/quests.ts`（引擎逻辑，非文案），只驱动 DIALOGS 数据。

## 审核与替换流程

1. 顾问逐条审核本清单（或按场景/任务线整段替换）。
2. 只改对应字符串与参数（第二节～第四节），不改动判定逻辑与引擎。
3. 替换后跑门禁：`npm test`（结构测试护航）→ `npm run build`。
4. 走查人工确认（见 `MANUAL_CHECKLIST.md`）。
5. 任务面板文案（`src/ui/questPanel.ts`）已全面 DOM API 化（P1-11），不再用 `innerHTML` 插值——
   替换任务文案无注入面；若后续新增展示组件，仍须沿用 DOM API 而非 `innerHTML`。
