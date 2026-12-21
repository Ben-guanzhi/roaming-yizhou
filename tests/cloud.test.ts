/**
 * 云存档合并策略（跨设备不丢进度）。
 */
import { describe, it, expect } from 'vitest';
import { mergeProgress } from '../src/core/cloud';
import { defaultProgress } from '../src/core/persistence';

describe('mergeProgress', () => {
  it('数组合并取并集（本地与云端各有独有项）', () => {
    const local = { ...defaultProgress(), checkins: ['a'], collected: ['x'] };
    const remote = { ...defaultProgress(), checkins: ['b'], collected: ['x', 'y'] };
    const m = mergeProgress(local, remote);
    expect(m.checkins.sort()).toEqual(['a', 'b']);
    expect(m.collected.sort()).toEqual(['x', 'y']);
  });

  it('任务完成取「或」，步骤取更大值', () => {
    const local = { ...defaultProgress(), quests: { a: true, b: false }, questSteps: { a: 2, b: 1 } };
    const remote = { ...defaultProgress(), quests: { a: false, b: true }, questSteps: { a: 1, b: 3 } };
    const m = mergeProgress(local, remote);
    expect(m.quests).toEqual({ a: true, b: true });
    expect(m.questSteps).toEqual({ a: 2, b: 3 });
  });

  it('本地设置（声音/画质）不被云端覆盖', () => {
    const local = { ...defaultProgress(), soundOn: false, quality: 'low' };
    const remote = { ...defaultProgress(), soundOn: true, quality: 'high' };
    const m = mergeProgress(local, remote);
    expect(m.soundOn).toBe(false);
    expect(m.quality).toBe('low');
  });

  it('空进度合并不丢字段', () => {
    const m = mergeProgress(defaultProgress(), defaultProgress());
    expect(Object.keys(m).sort()).toEqual(Object.keys(defaultProgress()).sort());
  });
});