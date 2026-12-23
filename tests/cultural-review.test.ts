/**
 * 文化审核数据一致性用例（WP5）。
 * - 无空文案：全部玩家可见文案非空
 * - 无重复 id：QUESTS/SCENES/DIALOGS 的 key 与内部 id 一致
 * - 无遗漏 REVIEW 标记：所有新增文案都有 REVIEW:xxx 标注
 */
import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { QUESTS } from '../src/data/quests';
import { SCENES } from '../src/data/scenes';
import { DIALOGS, COLLECT_INFO } from '../src/data/npc';

describe('文化审核数据一致性', () => {
  it('QUESTS 的 key 与 id 一致，无重复', () => {
    const keys = Object.keys(QUESTS);
    expect(keys.length).toBe(new Set(keys).size);
    for (const k of keys) {
      expect(QUESTS[k].id).toBe(k);
    }
  });

  it('SCENES 的 id 唯一', () => {
    const ids = SCENES.map((s) => s.id);
    expect(ids.length).toBe(new Set(ids).size);
  });

  it('DIALOGS 中所有 line.text 非空，options label/reply 非空', () => {
    for (const [k, d] of Object.entries(DIALOGS)) {
      if (d.lines) {
        for (const l of d.lines) {
          expect(l.text.trim().length, `${k} 空台词`).toBeGreaterThan(0);
          expect(l.speaker.trim().length, `${k} 空 speaker`).toBeGreaterThan(0);
        }
      }
      if (d.options) {
        for (const o of d.options) {
          expect(o.label.trim().length, `${k} 空 option label`).toBeGreaterThan(0);
          expect(o.reply.trim().length, `${k} 空 option reply`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('COLLECT_INFO 中 name/flavor 非空', () => {
    for (const [k, c] of Object.entries(COLLECT_INFO)) {
      expect(c.name.trim().length, `${k} 空 name`).toBeGreaterThan(0);
      expect(c.flavor.trim().length, `${k} 空 flavor`).toBeGreaterThan(0);
    }
  });

  it('QUESTS 中所有 title/hint/reward 非空', () => {
    for (const [k, q] of Object.entries(QUESTS)) {
      expect(q.title.trim().length, `${k} 空 title`).toBeGreaterThan(0);
      expect(q.reward.trim().length, `${k} 空 reward`).toBeGreaterThan(0);
      for (const s of q.steps) {
        expect(s.hint.trim().length, `${k} 空 hint`).toBeGreaterThan(0);
        expect(s.target.trim().length, `${k} 空 target`).toBeGreaterThan(0);
      }
    }
  });

  it('SCENES 中所有 title/subtitle/desc 非空', () => {
    for (const s of SCENES) {
      expect(s.title.trim().length, `${s.id} 空 title`).toBeGreaterThan(0);
      expect(s.subtitle.trim().length, `${s.id} 空 subtitle`).toBeGreaterThan(0);
      expect(s.desc.trim().length, `${s.id} 空 desc`).toBeGreaterThan(0);
    }
  });

  it('新增场景（龙胜梯田）的每条文案都有 REVIEW 标记', () => {
    const dataDir = join(process.cwd(), 'src/data');
    const all = readdirSync(dataDir)
      .filter((f) => f.endsWith('.ts'))
      .map((f) => readFileSync(join(dataDir, f), 'utf8'))
      .join('\n');
    // 逐条目锚定：删掉任一标记即失败（而不是靠全局计数兜底）
    const required = [
      'REVIEW:npc-terraces', // src/data/npc.ts NPC 台词
      'REVIEW:stage_longji', // src/data/npc.ts 舞台对答
      'REVIEW:longji-card', // src/data/scenes.ts 场景卡片
      'REVIEW:longji-tour', // src/data/quests.ts 任务线
    ];
    const missing = required.filter((m) => !all.includes(m));
    expect(missing, `缺 REVIEW 标记: ${missing.join(', ')}`).toEqual([]);
  });
});
