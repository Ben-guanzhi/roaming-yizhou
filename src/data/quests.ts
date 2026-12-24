/**
 * 任务数据：7 条任务线的全部文案（标题 / 提示 / 奖励）。
 *
 * 全部为游戏创作文本（非官方考据），供文化顾问整体替换：
 * 只改本文件的字符串即可，QuestDef 结构与引擎逻辑不动。
 * QuestStep 增加 `scene` 字段后支持跨场景任务线（阶段 4.5/4.6），旧任务无此字段不受影响。
 */
import type { QuestDef } from '../interactions/quests';
import type { ProgressData } from '../core/persistence';

export const QUESTS: Record<string, QuestDef> = {
  sipailou: {
    id: 'sipailou',
    title: '四门寻声',
    steps: [
      { type: 'talk', target: 'npc-south', hint: '南门外的阿婆：她说四门各有回声，先去南门听一听。', scene: 'sipailou' },
      { type: 'talk', target: 'npc-east', hint: '东门杂货铺掌柜：东门的回声藏在买卖的旧账里。', scene: 'sipailou' },
      { type: 'talk', target: 'npc-north', hint: '北门茶摊的姑娘：北门回声是茶香里的锣鼓。', scene: 'sipailou' },
      { type: 'perform', target: 'stage', hint: '四段都听过了，到街心彩调锣鼓点敲一段，拼出老城旋律。', scene: 'sipailou' },
    ],
    reward: '集齐四门回声，老城旋律在耳畔响起——你拿到了「四门回声」印记。',
  },
  huaiyuan: {
    id: 'huaiyuan',
    title: '怀远寻味',
    steps: [
      { type: 'talk', target: 'npc-p_attrice', hint: '码头边的豆腐圆婆婆：循着香味找齐三样小吃。', scene: 'huaiyuan' },
      { type: 'collect', target: 'food-niuroutiao', hint: '找到牛肉条摊，取一串尝尝。', scene: 'huaiyuan' },
      { type: 'collect', target: 'food-madagun', hint: '马打滚摊：糯米团裹豆粉，甜而不腻。', scene: 'huaiyuan' },
      { type: 'collect', target: 'food-doufangyuan', hint: '豆腐圆摊：外酥里嫩，蘸辣椒水。', scene: 'huaiyuan' },
      { type: 'perform', target: 'stage', hint: '三样小吃集齐，到彩调小舞台看一出戏，领怀远印章。', scene: 'huaiyuan' },
    ],
    reward: '怀远印章到手：老街的味道，从此记得。',
  },
  xiajian: {
    id: 'xiajian',
    title: '寻找三段山歌',
    steps: [
      { type: 'talk', target: 'npc-zhougong', hint: '竹筏上的周大哥：山歌第一句在筏头水里。' },
      { type: 'collect', target: 'song-verse-2', hint: '对歌台下拾得第二句歌词。' },
      { type: 'collect', target: 'song-verse-3', hint: '流河寨屋檐下，第三句歌词贴在梁上。' },
      { type: 'song', target: 'stage', hint: '三段齐了，在流河寨对歌台对上一回歌。' },
    ],
    reward: '对歌完成——河风替你把掌声送向对岸。',
  },
  market: {
    id: 'market',
    title: '圩日集市的鼓点',
    steps: [
      { type: 'talk', target: 'npc-jiejie', hint: '圩日阿姐：圩日开锣，先别急着逛，跟她搭句话。' },
      { type: 'folkgame', target: 'game-toss', hint: '阿姐说：先去绣球架接住三球，热热身。' },
      { type: 'folkgame', target: 'game-rhythm', hint: '扁担架等着你，跟着鼓点敲对四声。' },
      { type: 'talk', target: 'npc-jiejie', hint: '两场都过了，回阿姐处听她念收官的话。' },
    ],
    reward: '圩日印记到手：集市的鼓点，从此记在耳畔。',
  },
  // ---- 跨场景任务线（阶段 4.5）：四场景串联，每步固定所在场景 ----
  // REVIEW:wander-day (任务线文案，待文化顾问审核)
  'wander-day': {
    id: 'wander-day',
    title: '宜州一日',
    scenes: ['market', 'huaiyuan', 'xiajian', 'sipailou'],
    steps: [
      { type: 'talk', target: 'npc-jiejie', hint: '圩日阿姐：从集市出发，把宜州的一天走成一圈。', scene: 'market' },
      { type: 'perform', target: 'stage', hint: '怀远小舞台看一出戏，老街的味道先记一笔。', scene: 'huaiyuan' },
      { type: 'song', target: 'stage', hint: '流河寨对歌台对上一回歌，河风替你把话送远。', scene: 'xiajian' },
      { type: 'talk', target: 'npc-south', hint: '绕回四牌楼南门，阿婆守着这一天收尾。', scene: 'sipailou' },
    ],
    reward: '「宜州一日」印记：一天之内，圩市、老街、河湾与老城，走成一圈。',
  },
  // ---- 第二条跨场景任务线（阶段 4.6 多线并行）：四季歌圩，每季一步各定场景 ----
  // REVIEW:four-seasons (任务线文案，待文化顾问审核)
  'four-seasons': {
    id: 'four-seasons',
    title: '四季歌圩',
    scenes: ['market', 'xiajian', 'huaiyuan', 'sipailou'],
    steps: [
      { type: 'talk', target: 'npc-langgong', hint: '卖货郎：四季都有歌圩，先听他把四季的圩日说一遍。', scene: 'market' },
      { type: 'folkgame', target: 'game-toss', hint: '春歌圩·绣球：集市绣球架上接住三球。', scene: 'market' },
      { type: 'song', target: 'stage', hint: '夏歌圩·山歌：下枧河对歌台，对上一回歌。', scene: 'xiajian' },
      { type: 'perform', target: 'stage', hint: '秋歌圩·彩调：怀远小舞台看一出戏。', scene: 'huaiyuan' },
      { type: 'perform', target: 'stage', hint: '冬歌圩·锣鼓：四牌楼彩调锣鼓点敲一段。', scene: 'sipailou' },
      { type: 'folkgame', target: 'game-memory', hint: '收官·织锦：回集市织锦架，织一段收尾纹样。', scene: 'market' },
    ],
    reward: '「四季歌圩」印记：春夏秋冬，宜州的圩日一场都没落下。',
  },
  // ---- 第三条跨场景任务线（WP3 示例）：梯田四季行，每步固定所在场景 ----
  // REVIEW:longji-tour (跨场景任务线文案，待文化顾问审核)
  'longji-tour': {
    id: 'longji-tour',
    title: '梯田四季行',
    scenes: ['longji', 'market', 'huaiyuan', 'sipailou'],
    steps: [
      { type: 'talk', target: 'npc-terraces', hint: '梯田阿姐：层层梯田，一年一季，先听她说一说。', scene: 'longji' },
      { type: 'folkgame', target: 'game-toss', hint: '回集市绣球架接住三球，热热身。', scene: 'market' },
      { type: 'perform', target: 'stage', hint: '怀远小舞台看一出戏。', scene: 'huaiyuan' },
      { type: 'checkin', target: 'pavilion', hint: '绕回四牌楼街心打卡，收官。', scene: 'sipailou' },
    ],
    reward: '「梯田四季行」印记：梯田、圩市、老街、老城，走完一圈。',
  },
};

/** 一条任务线在主菜单的展示状态。 */
export interface QuestLineStatus {
  id: string;
  title: string;
  done: boolean;
  /** 当前步提示（未完成时）。 */
  hint: string | null;
}

/** 主菜单总进度印记汇总（纯数据，可测）。 */
export interface QuestSummary {
  total: number;
  done: number;
  lines: QuestLineStatus[];
}

/** 计算全部任务线的完成度（主菜单展示用；旧存档缺省字段自动视为未完成）。 */
export function questSummary(p: ProgressData): QuestSummary {
  const lines: QuestLineStatus[] = Object.values(QUESTS).map((q) => {
    const done = p.quests?.[q.id] === true;
    const idx = p.questSteps?.[q.id] ?? 0;
    return {
      id: q.id,
      title: q.title,
      done,
      hint: done ? null : (q.steps[idx]?.hint ?? null),
    };
  });
  return {
    total: lines.length,
    done: lines.filter((l) => l.done).length,
    lines,
  };
}