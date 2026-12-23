/**
 * 覆盖层回归：
 *  - 拍照模式退出时逐项恢复进入前显示状态（原本隐藏的面板不得被显示），重复 set(true) 幂等
 *  - 拍照模式点击提示条不退出，点击其他区域退出
 *  - 暂停菜单只有点击遮罩根节点才关闭，点击卡片/子元素不关闭
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { PhotoMode, PauseController } from '../src/ui/pause';
import { MenuController } from '../src/ui/menu';
import type { ProgressData } from '../src/core/persistence';
import { makeDoc, FakeEl, FakeDocument } from './helpers/fakeDom';

function progress(): ProgressData {
  return {
    soundOn: true, quality: 'high',
    checkins: [], collected: [], visited: [], performed: [], folkGames: [],
    quests: {}, questSteps: {},
  };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('PhotoMode 状态恢复', () => {
  function setup(): { photo: PhotoMode; doc: FakeDocument; els: Record<string, FakeEl> } {
    const { doc, els } = makeDoc(['menu', 'hud', 'dialog-overlay', 'account-panel', 'photo-hint']);
    // 初始：dialog 与 account 本来隐藏；menu/hud 可见
    els['dialog-overlay']!.classList.add('hidden');
    els['account-panel']!.classList.add('hidden');
    els['photo-hint']!.classList.add('hidden');
    vi.stubGlobal('document', doc);
    const photo = new PhotoMode(['menu', 'hud', 'dialog-overlay', 'account-panel'], () => {});
    return { photo, doc, els };
  }

  it('退出时恢复进入前状态：原本隐藏的面板保持隐藏', () => {
    const { photo, els } = setup();
    photo.set(true);
    expect(photo.isActive).toBe(true);
    expect(els['menu']!.classList.contains('hidden')).toBe(true);
    expect(els['hud']!.classList.contains('hidden')).toBe(true);
    expect(els['photo-hint']!.classList.contains('hidden')).toBe(false);

    photo.set(false);
    expect(els['menu']!.classList.contains('hidden')).toBe(false);
    expect(els['hud']!.classList.contains('hidden')).toBe(false);
    expect(els['dialog-overlay']!.classList.contains('hidden')).toBe(true);
    expect(els['account-panel']!.classList.contains('hidden')).toBe(true);
    expect(els['photo-hint']!.classList.contains('hidden')).toBe(true);
  });

  it('重复 set(true) 幂等：不得把「进入后隐藏」误记为初始隐藏', () => {
    const { photo, els } = setup();
    photo.set(true);
    photo.set(true);
    photo.set(false);
    expect(els['menu']!.classList.contains('hidden')).toBe(false);
    expect(els['hud']!.classList.contains('hidden')).toBe(false);
  });

  it('点击提示条不退出，点击其他区域退出', () => {
    const { photo, doc, els } = setup();
    photo.set(true);
    doc.fire('click', { target: els['photo-hint']! });
    expect(photo.isActive).toBe(true);
    doc.fire('click', { target: els['menu']! });
    expect(photo.isActive).toBe(false);
  });
});

describe('MenuController 进度印记渲染', () => {
  it('总印记经 DOM API 渲染（不写 innerHTML）并显示各线状态', () => {
    vi.stubGlobal('document', new FakeDocument());
    const root = new FakeEl('DIV');
    const ids = ['btn-sound', 'btn-quality', 'btn-account', 'progress-summary'];
    for (const id of ids) {
      const el = new FakeEl('DIV');
      el.id = id;
      root.appendChild(el);
    }
    const menu = new MenuController(root as unknown as HTMLElement, {
      enterScene: () => {}, onSoundToggle: () => {}, onQualityToggle: () => {}, onClear: () => {}, onAccount: () => {},
    });
    menu.syncState(progress(), { user: { username: '旅行者' } });
    const box = root.querySelector<FakeEl>('#progress-summary')!;
    expect(box.innerHTMLWrites).toBe(0);
    expect(box.textContent).toContain('总印记 0/');
    const account = root.querySelector<FakeEl>('#btn-account')!;
    expect(account.textContent).toBe('账号：旅行者');
  });
});

describe('PauseController 遮罩点击', () => {
  it('只有点到遮罩根节点才关闭，卡片内部 DIV 点击不关闭', () => {
    // 构造 root 与其子节点
    const { doc, els } = makeDoc(['pause-panel', 'btn-sound2', 'btn-quality2']);
    const root = els['pause-panel']!;
    const card = doc.createElement('div');
    card.className = 'card';
    root.appendChild(card);
    for (const id of ['btn-resume', 'btn-quest', 'btn-sound2', 'btn-quality2', 'btn-back']) {
      const b = doc.createElement('button');
      b.id = id;
      root.appendChild(b);
    }
    const sound = root.querySelector<FakeEl>('#btn-sound2');
    const quality = root.querySelector<FakeEl>('#btn-quality2');
    if (sound && quality) {
      // PauseController 字段从 document 查询这两个按钮
      (doc.byId as Map<string, FakeEl>).set('btn-sound2', sound);
      (doc.byId as Map<string, FakeEl>).set('btn-quality2', quality);
    }
    vi.stubGlobal('document', doc);
    let resumed = 0;
    const pause = new PauseController({
      onResume: () => { resumed++; },
      onQuest: () => {},
      onToggleSound: () => {},
      onToggleQuality: () => {},
      onBackToMenu: () => {},
    });
    pause.open(progress());
    root.fire('click', { target: card });
    expect(resumed).toBe(0);
    root.fire('click', { target: root });
    expect(resumed).toBe(1);
  });
});
