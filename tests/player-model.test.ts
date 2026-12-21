/**
 * 玩家模型：服饰部件与关键部件位置（头部/手臂枢轴）回归测试。
 * 之前 buildModel 用 g.children[6] 定位头部，但加入双臂后索引偏移，
 * 实际改到的是左臂枢轴；改为显式变量引用后，这里把位置钉住。
 */
import { describe, it, expect } from 'vitest';
import * as THREE from 'three';
import { Player } from '../src/player/player';

const BASE = { shirt: 0x4a7d8c, pants: 0x5a4a3a, hair: 0x2a221a, skin: 0xe8c8a8, bag: 0x8a5a34 };

function modelOf(p: Player): THREE.Group {
  return p.root.children[0] as THREE.Group;
}

describe('玩家模型服饰', () => {
  it('无服饰时为基础部件（13 个）', () => {
    const p = new Player(BASE);
    expect(modelOf(p).children.length).toBe(13);
  });

  it('帽子/头巾/坎肩各自增加对应部件数', () => {
    expect(modelOf(new Player({ ...BASE, hat: 0xc9a06a })).children.length).toBe(14);
    // 头巾 = 头顶 + 后脑两片
    expect(modelOf(new Player({ ...BASE, headscarf: 0xe8e0d0 })).children.length).toBe(15);
    expect(modelOf(new Player({ ...BASE, vest: 0x3a5a7a })).children.length).toBe(14);
    expect(modelOf(new Player({ ...BASE, hat: 0xc9a06a, headscarf: 0xe8e0d0, vest: 0x3a5a7a })).children.length).toBe(17);
  });

  it('双臂枢轴在肩部 y=1.1，头部在 y=1.42（不被索引错位）', () => {
    const g = modelOf(new Player(BASE));
    const pivots = g.children.filter((c) => c instanceof THREE.Group) as THREE.Group[];
    expect(pivots.length).toBe(2);
    for (const p of pivots) expect(p.position.y).toBeCloseTo(1.1, 5);
    const head = g.children.find((c) => !(c instanceof THREE.Group) && Math.abs(c.position.y - 1.42) < 1e-6);
    expect(head).toBeTruthy();
  });
});
