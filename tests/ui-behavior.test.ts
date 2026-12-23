/**
 * UI 行为回归（WP1-1）：
 *  - HudController 内容签名脏检查（lastKey）：内容不变不重建 DOM
 *  - DialogController 选错 match=false：保持打开、展示回复、onDone 不提前调用
 *  - MenuController ✔/▸ 状态与 hint、总印记 X/6
 * 沿用 tests/helpers/fakeDom.ts，行为断言，不暴露内部实现。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HudController } from '../src/ui/hud';
import { MenuController } from '../src/ui/menu';
import { DialogController } from '../src/ui/dialog';
import type { ProgressData } from '../src/core/persistence';
import type { QuestDef, QuestStep } from '../src/interactions/quests';
import { makeDoc, FakeDocument, FakeEl } from './helpers/fakeDom';

function progress(): ProgressData {
  return {
    soundOn: true,
    quality: 'high',
    checkins: [],
    collected: [],
    visited: [],
    performed: [],
    folkGames: [],
    quests: {},
    questSteps: {},
  };
}

function step(type: QuestStep['type'], target: string, hint: string): QuestStep {
  return { type, target, hint };
}

function makeQuest(id: string, title: string, steps: QuestStep[], reward = 'r'): QuestDef {
  return { id, title, steps, reward };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

/** HudController 需要的 document 节点全部为 #id，由 FakeDocument 按 id 解析。 */
function hudDoc(): { doc: FakeDocument; els: Record<string, FakeEl> } {
  return makeDoc(['hud', 'interact-prompt', 'interact-label', 'interact-btn', 'quest-hud']);
}

describe('HudController 脏检查与渲染', () => {
  it('相同内容连续 setQuestLines 不重建 DOM（lastKey 命中）', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    const hud = new HudController(() => {});
    const lines = [
      {
        quest: makeQuest('sipailou', '四门寻声', [step('talk', 'npc-south', '去南门找阿婆')]),
        hint: '去南门找阿婆',
        done: false,
      },
    ];
    hud.setQuestLines(lines);
    const firstChild0 = els['quest-hud']!.children[0];
    const firstText = els['quest-hud']!.textContent;
    hud.setQuestLines(lines);
    // 内容不变：不得重建 DOM，首行元素引用应保持不变
    expect(els['quest-hud']!.children[0]).toBe(firstChild0);
    expect(els['quest-hud']!.textContent).toBe(firstText);
  });

  it('内容变化会重建 DOM（引用应更新）', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    const hud = new HudController(() => {});
    const a = [
      { quest: makeQuest('sipailou', '四门寻声', [step('talk', 'npc-south', 'h1')]), hint: 'h1', done: false },
    ];
    const b = [
      { quest: makeQuest('huaiyuan', '怀远寻味', [step('collect', 'item', 'h2')]), hint: 'h2', done: false },
    ];
    hud.setQuestLines(a);
    const childA = els['quest-hud']!.children[0];
    hud.setQuestLines(b);
    // 内容变化：不得复用旧节点引用
    expect(els['quest-hud']!.children[0]).not.toBe(childA);
    expect(els['quest-hud']!.textContent).toContain('怀远寻味');
    expect(els['quest-hud']!.textContent).not.toContain('四门寻声');
  });

  it('setInteractTarget 相同 label 不重复写 DOM', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    const hud = new HudController(() => {});
    hud.setInteractTarget('和圩日阿姐搭话');
    const label1 = els['interact-label']!.textContent;
    const promptHidden1 = els['interact-prompt']!.classList.contains('hidden');
    hud.setInteractTarget('和圩日阿姐搭话');
    expect(els['interact-label']!.textContent).toBe(label1);
    expect(els['interact-prompt']!.classList.contains('hidden')).toBe(promptHidden1);
  });

  it('setInteractTarget 为 null 隐藏提示', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    const hud = new HudController(() => {});
    hud.setInteractTarget('交互');
    hud.setInteractTarget(null);
    expect(els['interact-prompt']!.classList.contains('hidden')).toBe(true);
    expect(els['interact-btn']!.style.display).toBe('none');
  });

  it('showQuestDone toast 立即出现，5 秒后消失', () => {
    vi.useFakeTimers();
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    // showQuestDone 调用 window.setTimeout/clearTimeout，需 stub window 并代理到全局计时器
    vi.stubGlobal('window', {
      setTimeout: globalThis.setTimeout.bind(globalThis),
      clearTimeout: globalThis.clearTimeout.bind(globalThis),
    } as unknown as Window);
    const hud = new HudController(() => {});
    hud.setQuestLines([]);
    hud.showQuestDone('已打卡：四牌楼');
    expect(els['quest-hud']!.textContent).toContain('已打卡：四牌楼');
    expect(els['quest-hud']!.classList.contains('hidden')).toBe(false);
    vi.advanceTimersByTime(5000);
    expect(els['quest-hud']!.textContent).not.toContain('已打卡：四牌楼');
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('全部任务线完成后 quest-hud 隐藏并清空', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    const hud = new HudController(() => {});
    hud.setQuestLines([]);
    expect(els['quest-hud']!.classList.contains('hidden')).toBe(true);
    expect(els['quest-hud']!.textContent).toBe('');
  });

  it('触屏窄屏只渲染首条并提示打开任务面板', () => {
    const { doc, els } = hudDoc();
    vi.stubGlobal('document', doc);
    doc.body.classList.add('touch');
    const hud = new HudController(() => {});
    const lines = [
      { quest: makeQuest('sipailou', '四门寻声', [step('talk', 'a', 'h1')]), hint: 'h1', done: false },
      { quest: makeQuest('huaiyuan', '怀远寻味', [step('collect', 'b', 'h2')]), hint: 'h2', done: false },
      { quest: makeQuest('xiajian', '寻找三段山歌', [step('song', 'c', 'h3')]), hint: 'h3', done: false },
    ];
    hud.setQuestLines(lines);
    expect(els['quest-hud']!.textContent).toContain('四门寻声');
    expect(els['quest-hud']!.textContent).not.toContain('怀远寻味');
    expect(els['quest-hud']!.textContent).toContain('共 3 条任务线');
    doc.body.classList.remove('touch');
    vi.unstubAllGlobals();
  });
});

describe('DialogController 选错后不立即关闭', () => {
  function dialogDoc(): { doc: FakeDocument; els: Record<string, FakeEl> } {
    return makeDoc(['dialog-overlay', 'dialog-speaker', 'dialog-text', 'dialog-options', 'dialog-next']);
  }

  it('options 选错 match=false：保持打开、展示回复、onDone 未调用；再 advance 才关闭并回调 false', () => {
    const { doc, els } = dialogDoc();
    vi.stubGlobal('document', doc);
    const root = els['dialog-overlay']!;
    let doneMatch: boolean | undefined;
    const dialog = new DialogController(root as unknown as HTMLElement, (matched) => {
      doneMatch = matched;
    });
    const data = {
      mode: 'options' as const,
      prompt: '选一句',
      options: [
        { label: '对的', match: true, reply: '不错' },
        { label: '错的', match: false, reply: '再想想' },
      ],
    };
    dialog.open(data, (matched) => {
      doneMatch = matched;
    });
    expect(dialog.isOpen).toBe(true);
    const opts = els['dialog-options']!.querySelectorAll<FakeEl>('button');
    const wrong = opts.find((b) => b.textContent === '错的')!;
    wrong.fire('click', {});
    expect(dialog.isOpen).toBe(true); // 不立即关闭
    expect(els['dialog-text']!.textContent).toBe('再想想'); // 展示回复
    expect(els['dialog-options']!.classList.contains('hidden')).toBe(true);
    expect(doneMatch).toBeUndefined(); // onDone 未调用
    dialog.advance(); // 再 E/点击才关闭
    expect(dialog.isOpen).toBe(false);
    expect(doneMatch).toBe(false);
  });

  it('options 未选择时 advance 不推进、不关闭', () => {
    const { doc, els } = dialogDoc();
    vi.stubGlobal('document', doc);
    const root = els['dialog-overlay']!;
    let beforeOpenCalls = 0;
    let doneCalls = 0;
    const dialog = new DialogController(root as unknown as HTMLElement, () => {
      beforeOpenCalls++;
    });
    dialog.open(
      { mode: 'options', prompt: '选', options: [{ label: 'A', match: true, reply: 'ok' }] },
      () => {
        doneCalls++;
      },
    );
    // onBeforeOpen 在 open() 内部被调用一次，不应计入 doneCalls
    expect(beforeOpenCalls).toBe(1);
    expect(doneCalls).toBe(0);
    dialog.advance();
    expect(dialog.isOpen).toBe(true);
    expect(doneCalls).toBe(0);
  });

  it('sequence 播放完后 onDone 传 true', () => {
    const { doc, els } = dialogDoc();
    vi.stubGlobal('document', doc);
    const root = els['dialog-overlay']!;
    let doneMatch: boolean | undefined;
    const dialog = new DialogController(root as unknown as HTMLElement, (matched) => {
      doneMatch = matched;
    });
    dialog.open(
      {
        mode: 'sequence',
        lines: [
          { speaker: '阿婆', text: '第一句' },
          { speaker: '阿婆', text: '第二句' },
        ],
      },
      (matched) => {
        doneMatch = matched;
      },
    );
    expect(dialog.isOpen).toBe(true);
    dialog.advance(); // 第一句 -> 第二句
    expect(dialog.isOpen).toBe(true);
    expect(doneMatch).toBeUndefined();
    dialog.advance(); // 第二句 -> 结束
    expect(dialog.isOpen).toBe(false);
    expect(doneMatch).toBe(true);
  });
});

describe('MenuController 状态与 hint', () => {
  function buildMenuRoot(): { root: FakeEl; box: FakeEl; account: FakeEl } {
    const root = new FakeEl('DIV');
    for (const id of ['btn-sound', 'btn-quality', 'btn-account', 'progress-summary']) {
      const el = new FakeEl('DIV');
      el.id = id;
      root.appendChild(el);
    }
    return {
      root,
      box: root.querySelector<FakeEl>('#progress-summary')!,
      account: root.querySelector<FakeEl>('#btn-account')!,
    };
  }

  it('未完成线显示 ▸ 与 hint，完成线显示 ✔，总印记 X/7', () => {
    const { root, box, account } = buildMenuRoot();
    vi.stubGlobal('document', new FakeDocument());
    const menu = new MenuController(root as unknown as HTMLElement, {
      enterScene: () => {},
      onSoundToggle: () => {},
      onQualityToggle: () => {},
      onClear: () => {},
      onAccount: () => {},
    });
    const p = progress();
    p.quests = { sipailou: true, huaiyuan: false };
    p.questSteps = { sipailou: 3, huaiyuan: 1 };
    menu.syncState(p);
    expect(box.textContent).toContain('总印记 1/7');
    expect(box.textContent).toContain('✔ 四门寻声');
    expect(box.textContent).toContain('▸ 怀远寻味');
    expect(box.textContent).not.toContain('✔ 怀远寻味');
    expect(account.textContent).toBe('登录 / 注册');
  });
});
