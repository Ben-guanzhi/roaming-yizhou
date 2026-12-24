/**
 * 主菜单配置：五个场景入口与操作说明。
 *
 * 场景标题与简介为游戏创作文本（非官方考据），供文化顾问整体替换：
 * 只改本文件字符串即可，菜单渲染逻辑不动。
 * 缩略图首版用 CSS 渐变占位，后续可替换为 public/assets 图片。
 */

/**
 * 打卡点中文名（打卡提示与场景交互点共用；id 与各场景 checkin 交互点一致）。
 * 文化文本集中在此，待文化顾问审核。
 */
// REVIEW:checkin-labels（打卡点提示名，待文化顾问审核）
export const CHECKIN_LABELS: Record<string, string> = {
  pavilion: '四牌楼',
  'shop-tcm': '回春药材铺',
  'shop-bank': '万丰钱庄',
  'shop-tea': '听雨茶楼',
  'shop-cloth': '锦昌布行',
  'shop-grain': '丰禾粮铺',
  wharf: '古码头',
  village: '流河寨',
  'checkin-gate': '圩日牌坊',
  'checkin-terrace': '梯田观景台',
};
export interface SceneConfig {
  id: string;
  title: string;
  subtitle: string;
  /** 场景缩略图（CSS 渐变占位） */
  thumb: string;
  desc: string;
}

export const SCENES: SceneConfig[] = [
  // REVIEW:sipailou-card (场景卡片文案，待文化顾问审核)
  {
    id: 'sipailou',
    title: '四牌楼老城',
    subtitle: '十字街心的老楼与四通门洞',
    thumb: 'linear-gradient(160deg,#c9c2b4 0%,#a89f8c 55%,#8a5a4a 100%)',
    desc: '穿过四个方向的门洞，听一听四段老城记忆，凑出一段主题旋律。',
  },
  // REVIEW:huaiyuan-card (场景卡片文案，待文化顾问审核)
  {
    id: 'huaiyuan',
    title: '怀远古镇',
    subtitle: '骑楼老街 · 古码头 · 寻味印记',
    thumb: 'linear-gradient(160deg,#b8a48c 0%,#8f7b60 55%,#c9a86a 100%)',
    desc: '在柱廊与支巷间寻味：牛肉条、马打滚、豆腐圆，集齐怀远印章。',
  },
  // REVIEW:xiajian-card (场景卡片文案，待文化顾问审核)
  {
    id: 'xiajian',
    title: '下枧河',
    subtitle: '喀斯特峰林 · 竹筏 · 对歌',
    thumb: 'linear-gradient(160deg,#a8d8b9 0%,#6fae8e 55%,#4a7d8c 100%)',
    desc: '沿河寻找三段山歌线索，在流河寨对歌台完成一次对歌。',
  },
  // REVIEW:market-card (场景卡片文案，待文化顾问审核)
  {
    id: 'market',
    title: '歌圩集市',
    subtitle: '环形市集 · 彩调小戏台 · 民俗小游戏',
    thumb: 'linear-gradient(160deg,#d8a86a 0%,#c97a5a 55%,#8a4a3a 100%)',
    desc: '圩日集市开锣：接了圩日阿姐的话，完成两场民俗小游戏，凑齐圩日印记。',
  },
  // REVIEW:longji-card (场景卡片文案，待文化顾问审核)
  {
    id: 'longji',
    title: '龙胜梯田',
    subtitle: '层层梯田 · 吊脚楼 · 彩调舞台',
    thumb: 'linear-gradient(160deg,#8aa896 0%,#6a8a7c 55%,#4a7d8c 100%)',
    desc: '走进层层梯田，在吊脚楼寨子旁听梯田阿姐讲述，到寨头彩调舞台凑一段旋律。',
  },
];

export const CONTROLS_HINT: string[] = [
  'WASD / 方向键：移动',
  '鼠标拖动：旋转视角 · 滚轮：缩放',
  'E：交互 · Esc：菜单 · P：拍照模式',
  '移动端：左摇杆移动 · 右侧拖动视角 · 交互按钮',
];

/** 场景 id → 中文名（跨场景任务线提示用）。 */
export function sceneTitle(id: string): string {
  return SCENES.find((s) => s.id === id)?.title ?? id;
}