/**
 * HUD 任务线渲染（移动端触屏折叠）用最小 DOM 替身验证，无需真机。
 * 覆盖：触屏只显示首条任务线并折叠提示 / 单条不折叠 / 桌面显示全部 / 无活动线时隐藏 /
 * 文案经 textContent 写入（不拼 HTML，不构成注入面）。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { HudController, type QuestLineView } from '../src/ui/hud';
import type { QuestDef } from '../src/interactions/quests';
import { makeDoc, type FakeEl } from './helpers/fakeDom';

const QUEST = (id: string, title: string): QuestDef => ({ id, title, steps: [], reward: `${id}奖励` });

const LINES: QuestLineView[] = [
  { quest: QUEST('a', 'A线'), hint: '第一步', done: false },
  { quest: QUEST('b', 'B线'), hint: '第二步', done: false },
  { quest: QUEST('c', 'C线'), hint: null, done: false },
];

function setup(touch: boolean): { hud: HudController; box: FakeEl } {
  const { doc, els } = makeDoc(['interact-prompt', 'interact-label', 'interact-btn', 'quest-hud', 'hud']);
  if (touch) doc.body.classList.add('touch');
  vi.stubGlobal('document', doc);
  vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
  const hud = new HudController(() => {});
  return { hud, box: els['quest-hud']! };
}

beforeEach(() => {
  vi.unstubAllGlobals();
});
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('HUD 任务线渲染（触屏折叠）', () => {
  it('触屏且多线：只显示首条，其余折叠为提示', () => {
    const { hud, box } = setup(true);
    hud.setQuestLines(LINES);
    const text = box.textContent;
    expect(text).toContain('A线');
    expect(text).not.toContain('B线');
    expect(text).not.toContain('C线');
    expect(text).toContain('共 3 条任务线');
    const more = box.children.find((c) => c.className.includes('qmore'));
    expect(more?.title).toBe('任务面板查看全部');
  });

  it('触屏且单条：显示该条，无折叠提示', () => {
    const { hud, box } = setup(true);
    hud.setQuestLines([LINES[0]!]);
    const text = box.textContent;
    expect(text).toContain('A线');
    expect(text).not.toContain('打开任务面板查看全部');
  });

  it('桌面：显示全部任务线', () => {
    const { hud, box } = setup(false);
    hud.setQuestLines(LINES);
    const text = box.textContent;
    expect(text).toContain('A线');
    expect(text).toContain('B线');
    expect(text).toContain('C线');
    expect(text).not.toContain('打开任务面板查看全部');
  });

  it('无活动任务线：HUD 隐藏', () => {
    const { hud, box } = setup(false);
    hud.setQuestLines([]);
    expect(box.classList.contains('hidden')).toBe(true);
  });

  it('hide 清理残留：提示、toast 与任务缓存清空；重新 show 后旧任务不复活', () => {
    const { doc, els } = makeDoc(['interact-prompt', 'interact-label', 'interact-btn', 'quest-hud', 'hud']);
    vi.stubGlobal('document', doc);
    vi.stubGlobal('window', { setTimeout: () => 0, clearTimeout: () => {} });
    const hud = new HudController(() => {});
    const box = els['quest-hud']!;
    hud.show();
    hud.setInteractTarget('按 E 与阿婆交谈');
    hud.setQuestLines(LINES);
    hud.showQuestDone('打卡成功');
    expect(box.textContent).toContain('打卡成功');
    expect(els['interact-prompt']!.classList.contains('hidden')).toBe(false);
    hud.hide();
    expect(els['hud']!.classList.contains('hidden')).toBe(true);
    expect(els['interact-prompt']!.classList.contains('hidden')).toBe(true);
    expect(els['interact-btn']!.style.display).toBe('none');
    expect(box.textContent).toBe('');
    expect(box.classList.contains('hidden')).toBe(true);
    // 重新 show 但尚未设新任务线：旧 toast / 旧任务不得复活
    hud.show();
    expect(box.textContent).not.toContain('打卡成功');
    hud.setQuestLines(LINES);
    expect(box.textContent).toContain('A线');
    expect(box.textContent).not.toContain('打卡成功');
  });

  it('任务文案原样经 textContent 写入：不拼 HTML（XSS 不成立）', () => {
    const { hud, box } = setup(false);
    const payload = '<img src=x onerror=alert(1)>';
    hud.setQuestLines([{ quest: QUEST('x', payload), hint: payload, done: false }]);
    expect(box.textContent).toContain(payload);
    expect(box.innerHTMLWrites).toBe(0);
  });
});
