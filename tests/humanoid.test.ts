/**
 * 人形几何：四种持物道具全部能生成（并入人形单几何，不额外增加 Draw Call）。
 */
import { describe, it, expect } from 'vitest';
import { buildHumanoidGeo } from '../src/core/humanoid';

describe('buildHumanoidGeo 持物道具', () => {
  it('四种持物均生成非空几何（位置/法线数据存在）', () => {
    for (const prop of ['basket', 'pipe', 'gourd', 'pole'] as const) {
      const geo = buildHumanoidGeo(0x8a5a3a, 0x4a3a2a, 0x2a1a10, 0xe8c8a8, { prop });
      expect(geo.getAttribute('position').count).toBeGreaterThan(0);
      geo.dispose();
    }
  });

  it('无持物 / 部分字段缺省均可生成', () => {
    const plain = buildHumanoidGeo(0x8a5a3a, 0x4a3a2a, 0x2a1a10, 0xe8c8a8, {});
    expect(plain.getAttribute('position').count).toBeGreaterThan(0);
    plain.dispose();
    const full = buildHumanoidGeo(0x8a5a3a, 0x4a3a2a, 0x2a1a10, 0xe8c8a8, {
      hat: 0xc9a06a, headscarf: 0xe8e0d0, sash: 0x6a4527, apron: 0xc9b48a, vest: 0x6a4527,
      hairStyle: 'bun', frame: 'stout', prop: 'basket',
    });
    expect(full.getAttribute('position').count).toBeGreaterThan(0);
    full.dispose();
  });
});