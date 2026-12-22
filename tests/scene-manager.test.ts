/**
 * SceneManager 语义回归：module（场景模块，含交互表）与 scene（THREE 场景）不可混用。
 * 历史 bug：main 曾用 manager.scene 取 interactions（THREE.Scene 无该字段）导致进场景报错。
 */
import { describe, it, expect, beforeAll, vi } from 'vitest';
import * as THREE from 'three';
import { SceneManager, type SceneModule } from '../src/core/sceneManager';
import type { Renderer } from '../src/core/renderer';
import { InteractionRegistry } from '../src/interactions/registry';

beforeAll(() => {
  // node 环境无 rAF：enter/backToMenu 内部让帧用
  vi.stubGlobal('requestAnimationFrame', (cb: (t: number) => void) => setTimeout(() => cb(0), 0));
});

function fakeRenderer(): Renderer {
  return { quality: 'high' } as unknown as Renderer;
}

function fakeModule(id: string): SceneModule {
  return {
    sceneKey: id,
    title: id,
    scene: new THREE.Scene(),
    interactions: new InteractionRegistry(),
    create: () => {},
    update: () => {},
    dispose: () => {},
  };
}

function makeManager() {
  const m = new SceneManager(fakeRenderer(), 800, 600);
  m.bindRuntime({} as never, {} as never, {} as never, { showQuestDone: () => {} });
  return m;
}

describe('SceneManager module/scene 语义', () => {
  it('enter 后 module 为场景模块（含 interactions），scene 为 THREE 场景', async () => {
    const mgr = makeManager();
    const mod = fakeModule('sipailou');
    await mgr.enter(mod, 'high', { overlay: null, text: () => {} });
    expect(mgr.module).toBe(mod);
    expect(mgr.module?.interactions).toBeInstanceOf(InteractionRegistry);
    expect(mgr.scene).toBe(mod.scene);
    expect(mgr.scene).not.toBe(mod);
    expect(mgr.playing).toBe(true);
  });

  it('菜单态 module/scene 为 null，playing=false', () => {
    const mgr = makeManager();
    expect(mgr.module).toBeNull();
    expect(mgr.scene).toBeNull();
    expect(mgr.playing).toBe(false);
  });

  it('backToMenu 后释放场景，module/scene 归零', async () => {
    const mgr = makeManager();
    const mod = fakeModule('market');
    await mgr.enter(mod, 'high', { overlay: null, text: () => {} });
    await mgr.backToMenu({ overlay: null, text: () => {} });
    expect(mgr.module).toBeNull();
    expect(mgr.scene).toBeNull();
    expect(mgr.playing).toBe(false);
    expect(mgr.disposedScenes).toBe(1);
  });

  it('未提供 interactions 的模块也不报错（可选字段）', async () => {
    const mgr = makeManager();
    const mod: SceneModule = { sceneKey: 'x', title: 'x', scene: new THREE.Scene(), create: () => {}, update: () => {}, dispose: () => {} };
    await mgr.enter(mod, 'high', { overlay: null, text: () => {} });
    expect(mgr.module?.interactions).toBeUndefined();
  });
});