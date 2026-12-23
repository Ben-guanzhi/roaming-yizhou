/**
 * NPC / 舞台 / 小游戏开场对白数据。
 *
 * 全部为游戏创作文本（非官方考据），供文化顾问整体替换：
 * 只改本文件与 quests.ts / scenes.ts 的字符串即可，不动任何逻辑。
 * DialogMode:
 *  - 'sequence'   依次播放数条，播完标记 visited
 *  - 'options'    选项对话（对歌类），由 options 数据驱动
 */
export interface DialogLine {
  speaker: string;
  text: string;
}

export interface DialogOption {
  /** 选项文案 */
  label: string;
  /** 该项是否韵脚/意象匹配（true 为正解，false 为陪衬） */
  match: boolean;
  /** 选择后的台词 */
  reply: string;
}

export type DialogMode = 'sequence' | 'options';

export interface DialogData {
  mode: DialogMode;
  lines?: DialogLine[];
  /** options 模式下，展示给玩家的问题 */
  prompt?: string;
  options?: DialogOption[];
}

export const DIALOGS: Record<string, DialogData> = {
  // ---- 四牌楼老城 ----
  'npc-south': {
    mode: 'sequence',
    lines: [
      { speaker: '南门阿婆', text: '后生仔，第一次来四牌楼呀？站定了，听——四个门洞各留一段回声。' },
      { speaker: '南门阿婆', text: '南门这声，是挑担人的号子，扁担压肩也能压出调子来。' },
      { speaker: '南门阿婆', text: '去东门问问掌柜，再去北门茶摊坐坐，四段齐了，街心的锣鼓点才肯响。' },
    ],
  },
  'npc-east': {
    mode: 'sequence',
    lines: [
      { speaker: '杂货铺掌柜', text: '欢迎来看看！东门的回声？算盘一响，那就是。' },
      { speaker: '杂货铺掌柜', text: '旧账本里夹着半页戏报——东门的声音，是从买卖里长出来的。' },
      { speaker: '杂货铺掌柜', text: '北门茶摊的姑娘唱得也好，去听一听吧。' },
    ],
  },
  'npc-north': {
    mode: 'sequence',
    lines: [
      { speaker: '茶摊姑娘', text: '喝茶呀～北门的回声最是好听，茶香里夹着彩调开场的锣鼓。' },
      { speaker: '茶摊姑娘', text: '彩调一开腔，四面八方的回声就都活过来了。' },
      { speaker: '茶摊姑娘', text: '四段都齐了，就到街心锣鼓点敲一段，拼出老城旋律。' },
    ],
  },
  // ---- 怀远古镇 ----
  'npc-p_attrice': {
    mode: 'sequence',
    lines: [
      { speaker: '豆腐圆婆婆', text: '细伢子，老街三样味道：牛肉条、马打滚、豆腐圆，一样都不能少。' },
      { speaker: '豆腐圆婆婆', text: '找齐三样，再到彩调舞台看戏，印章就到手咯。' },
      { speaker: '豆腐圆婆婆', text: '老街的日子慢，一碗豆腐圆下肚，急事也能等一等。' },
    ],
  },
  // ---- 下枧河 ----
  'npc-zhougong': {
    mode: 'sequence',
    lines: [
      { speaker: '周大哥', text: '上筏咯！下枧河的水，一年四季都是绿的。' },
      { speaker: '周大哥', text: '第一句山歌我给你起头：山高不过——后头的话，泡在水里的，拾得到的。' },
      { speaker: '周大哥', text: '第二句在对歌台下，第三句在流河寨的屋檐。找齐了对歌去！' },
    ],
  },
  'npc-amiu': {
    mode: 'sequence',
    lines: [
      { speaker: '寨里阿妹', text: '欢迎来流河寨！看这吊脚楼，底下架空，防潮又通风。' },
      { speaker: '寨里阿妹', text: '屋檐下贴的那张纸，就是第三句歌词，别错过了。' },
      { speaker: '寨里阿妹', text: '对歌台在河湾那边，三句齐全就能对上一回。河对岸的山，应得可快了。' },
    ],
  },
  // ---- 舞台对答（四场景） ----
  stage_sipailou: {
    mode: 'options',
    prompt: '把四段回声按顺序拼起来？',
    options: [
      { label: '号子 → 算盘 → 锣鼓 → 河风', match: true, reply: '对了！四门回声连成一段老城旋律。' },
      { label: '锣鼓 → 号子 → 河风 → 算盘', match: false, reply: '顺序乱了，再听听四边的声音。' },
      { label: '算盘 → 河风 → 号子 → 锣鼓', match: false, reply: '河风放早了，最后再送出去。' },
    ],
  },
  stage_huaiyuan: {
    mode: 'options',
    prompt: '彩调开锣，先唱哪一折？',
    options: [
      { label: '《王三打鸟》选段', match: true, reply: '好！锣鼓一响，印章盖上了。' },
      { label: '《刘三姐》选段', match: false, reply: '这是下枧河的曲子，这里唱彩调。' },
      { label: '粤剧《帝女花》选段', match: false, reply: '腔口不对，怀远人哼的是彩调。' },
    ],
  },
  stage_xiajian: {
    mode: 'options',
    prompt: '对歌台接一句：山高不过——',
    options: [
      { label: '青山，绿不过河水', match: true, reply: '接得好！对岸的山也应了一句。' },
      { label: '高楼，遮不过月亮', match: false, reply: '山下没有高楼，再想想。' },
      { label: '大坝，挡不过风雨', match: false, reply: '河水不挡风雨，它载竹筏。' },
    ],
  },
  // ---- 歌圩集市 ----
  'npc-jiejie': {
    mode: 'sequence',
    lines: [
      { speaker: '圩日阿姐', text: '圩日开锣啦！远方的客人，先别急着逛，跟我把这三件事记牢。' },
      { speaker: '圩日阿姐', text: '先去绣球架接住三球，热热身；再上扁担架，跟着鼓点敲对四声。' },
      { speaker: '圩日阿姐', text: '两场都过了，回来找我，圩日印记就是你的。' },
    ],
  },
  'npc-langgong': {
    mode: 'sequence',
    lines: [
      { speaker: '卖货郎', text: '针头线脑、糖粒子，应有尽有！' },
      { speaker: '卖货郎', text: '绣球要用手接，扁担要跟着鼓点——慢慢来，不急。' },
      { speaker: '卖货郎', text: '北边新支了织锦架：纹样亮一遍，按色线织回去，手要稳，心要记。' },
    ],
  },
  'game-toss': {
    mode: 'sequence',
    lines: [
      { speaker: '绣球架', text: '绣球架支起来了——歌圩上的绣球，要用手接才作数。接住三球，才算热身。' },
    ],
  },
  'game-rhythm': {
    mode: 'sequence',
    lines: [
      { speaker: '扁担架', text: '扁担架咚咚响——跟着鼓点敲对四声，脚下踩稳，肩上放松。' },
    ],
  },
  // ---- 龙胜梯田（WP3 示例场景）----
  // REVIEW:npc-terraces (NPC 台词，待文化顾问审核)
  'npc-terraces': {
    mode: 'sequence',
    lines: [
      { speaker: '梯田阿姐', text: '梯田一层压一层，水从高处往下走，人跟着水走。' },
      { speaker: '梯田阿姐', text: '往寨头看，彩调舞台在等着你。' },
      { speaker: '梯田阿姐', text: '梯田里的水，映着四面的山，也映着人的心。' },
    ],
  },
  // REVIEW:stage_longji (舞台对答，待文化顾问审核)
  stage_longji: {
    mode: 'options',
    prompt: '梯田彩调，唱哪一折？',
    options: [
      { label: '《梯田歌》选段', match: true, reply: '好！锣鼓一响，梯田印记到手。' },
      { label: '《山歌》选段', match: false, reply: '山歌在下枧河，这里唱的是彩调。' },
      { label: '粤曲选段', match: false, reply: '腔口不对，这里人哼梯田调。' },
    ],
  },
};

/** 收集物展示文案（小吃/歌词）。 */
export const COLLECT_INFO: Record<string, { name: string; flavor: string }> = {
  'food-niuroutiao': { name: '牛肉条', flavor: '卤香透骨，嚼劲十足，圩日人手一串。' },
  'food-madagun': { name: '马打滚', flavor: '糯米团在豆粉里一滚，甜糯滚烫。' },
  'food-doufangyuan': { name: '豆腐圆', flavor: '外酥里嫩，蘸辣椒水一绝。' },
  'song-verse-2': { name: '第二句歌词', flavor: '对歌台下拾得的纸条，字迹娟秀，还带着茶香。' },
  'song-verse-3': { name: '第三句歌词', flavor: '贴在流河寨梁上，沾着竹香与炊烟。' },
};