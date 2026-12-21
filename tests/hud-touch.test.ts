/**
 * HUD 任务线渲染（移动端触屏折叠）用最小 DOM stub 验证，无需真机。
 * 覆盖：触屏只显示首条任务线并折叠提示 / 单条不折叠 / 桌面显示全部 / 无活动线时隐藏。
 */
import { describe, it, expect, beforeAll } from 'vitest';
import { HudController, type QuestLineView } from '../src/ui/hud';
import type { QuestDef } from '../src/interactions/quests';

interface ClassList {
  add: (c: string) => void;
  remove: (c: string) => void;
  contains: (c: string) => boolean;
}

/** 可记录 class 的 classList stub，支持 add/remove/contains。 */
class StubClassList {
  private cls = new Set<string>();
  add(c: string): void {
    this.cls.add(c);
  }
  remove(c: string): void {
    this.cls.delete(c);
  }
  contains(c: string): boolean {
    return this.cls.has(c);
  }
}

/** 最小 DOM 元素 stub：够 HUD 渲染（innerHTML / classList / style / addEventListener）使用。 */
class StubEl {
  readonly _htmlVal = '';
  classList: StubClassList;
  style: Record<string, string>;
  addEventListener = () => {};

  constructor(public touch = false) {
    this.classList = new StubClassList();
    this.style = {};
  }

  get _html(): string {
    return this._htmlVal;
  }

  set _html(v: string) {
    this._htmlVal = v;
  }

  get innerHTML(): string {
    return this._htmlVal;
  }

  set innerHTML(v: string) {
    this._htmlVal = v;
  }
}

/** 最小 document stub：querySelector 任意选择器都返回元素，body 可控制 touch 类。 */
function documentStub(bodyTouch: boolean): unknown {
  const body = new StubEl(bodyTouch);
  if (bodyTouch) body.classList.add('touch');
  return {
    body,
    querySelector: () => new StubEl(false),
  };
}

const QUEST = (id: string, title: string): QuestDef => ({ id, title, steps: [], reward: `${id}奖励` });

const LINES: QuestLineView[] = [
  { quest: QUEST('a', 'A线'), hint: '第一步', done: false },
  { quest: QUEST('b', 'B线'), hint: '第二步', done: false },
  { quest: QUEST('c', 'C线'), hint: null, done: false },
];

beforeAll(() => {
  (globalThis as { window?: unknown }).window = {
    setTimeout: () => 0,
    clearTimeout: () => {},
  };
});

describe('HUD 任务线渲染（触屏折叠）', () => {
  it('触屏且多线：只显示首条，其余折叠为提示', () => {
    (globalThis as { document?: unknown }).document = documentStub(true);
    const hud = new HudController(() => {});
    hud.setQuestLines(LINES);
    const html = hud.questHud._html;
    expect(html).toContain('A线');
    expect(html).not.toContain('B线');
    expect(html).not.toContain('C线');
    expect(html).toContain('共 3 条任务线');
    expect(html).toContain('任务面板查看全部');
  });

  it('触屏且单条：显示该条，无折叠提示', () => {
    (globalThis as { document?: unknown }).document = documentStub(true);
    const hud = new HudController(() => {});
    hud.setQuestLines([LINES[0]]);
    const html = hud.questHud._html;
    expect(html).toContain('A线');
    expect(html).not.toContain('打开任务面板查看全部');
  });

  it('桌面：显示全部任务线', () => {
    (globalThis as { document?: unknown }).document = documentStub(false);
    const hud = new HudController(() => {});
    hud.setQuestLines(LINES);
    const html = hud.questHud._html;
    expect(html).toContain('A线');
    expect(html).toContain('B线');
    expect(html).toContain('C线');
    expect(html).not.toContain('打开任务面板查看全部');
  });

  it('无活动任务线：HUD 隐藏', () => {
    (globalThis as { document?: unknown }).document = documentStub(false);
    const hud = new HudController(() => {});
    hud.setQuestLines([]);
    expect(hud.questHud.classList.contains('hidden')).toBe(true);
  });
});
