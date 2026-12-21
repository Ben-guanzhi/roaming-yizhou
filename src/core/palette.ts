/**
 * 全局共享调色板（最终美化：三场景统一视觉基线）。
 *
 * 各场景 C 保留场景特色，但公共语义（木/瓦/石/水/灯/招牌）
 * 一律引用本表，保证三场景一起看是同一套玩具感配色。
 * 改这里即三场景生效。
 */
export const P = {
  // 木色系（摊位/台板/柱子）
  wood: 0x8a5a34,
  woodDark: 0x6a4527,
  // 屋顶系（深褐瓦）
  roof: 0x5f5142,
  roofDark: 0x4a3e34,
  // 石墙系（青灰）
  wall: 0x9a9184,
  wallDark: 0x857c70,
  // 招牌 / 匾额（暖木金）
  sign: 0xc9a06a,
  // 灯笼（暖橙红）
  lantern: 0xd05a3a,
  lanternWarm: 0xffd98a,
  // 水系（碧绿青）
  water: 0x4a8a7c,
  waterDeep: 0x3a7468,
  // 绿系（植被）
  green: 0x5a8a4a,
  greenDark: 0x4a7440,
  // 红系（装饰/戏服）
  red: 0xa83c2c,
  // 皮肤 / 发色（NPC 共用）
  skin: 0xe8c8a8,
  hair: 0x2a221a,
} as const;

/** 场景地面暖调（老街土黄）。 */
export const GROUND_WARM = 0xb8ad97;
/** 场景地面凉调（河谷草绿）。 */
export const GROUND_COOL = 0xa8c98a;

/** 夜空 / 雾的基色（浅青白，统一三场景雾色）。 */
export const FOG_SKY = 0xc8dce8;
export const FOG_COOL = 0xc8e0d0;

/** 天空穹顶天顶色（地平线色用 FOG_*，与雾和谐衔接） */
export const SKY_TOP_WARM = 0x6fa8d8;
export const SKY_TOP_COOL = 0x5f9fd0;
/** 天空穹顶中段色（顶部与地平线之间的过渡带，可逐场景微调） */
export const SKY_MID_WARM = 0x97bfdf;
export const SKY_MID_COOL = 0x8ebcd0;