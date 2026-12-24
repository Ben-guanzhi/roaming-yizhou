#!/usr/bin/env node
/**
 * 文化审核清单 CSV 生成脚本（WP5）。
 *
 * 用法：node scripts/build-cultural-review-csv.mjs
 *
 * 从 `src/data/{scenes,quests,npc}.ts` 重建 `docs/cultural-review-full.csv`：
 *  - 行号按当前源码实时定位（避免新增文案后 CSV 行号漂移）。
 *  - 新增 `checkin-*` 行（打卡点提示名，CHECKIN_LABELS）。
 *  - 只导出原文；替换稿列留空，供文化顾问填写后用 `scripts/rewrite-copy.mjs --apply` 回写。
 *
 * 红线（C1）：只输出文案原文与行号，不改步序/判定参数/QuestDef 结构。
 */

import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();
const SRC = path.join(ROOT, 'src/data');
const OUT = path.join(ROOT, 'docs/cultural-review-full.csv');

const HEADER = 'id,文件,行号,类型,原文,待核实点,顾问结论,替换稿';

const POINT_BY_TYPE = {
  '场景卡片-title': '场景文案，待文化顾问审核',
  '场景卡片-subtitle': '场景文案，待文化顾问审核',
  '场景卡片-desc': '场景文案，待文化顾问审核',
  '打卡点提示名': '打卡点文案，待文化顾问审核',
  '任务标题': '任务线名称，待文化顾问审核',
  '任务提示': '任务步骤描述，待文化顾问审核',
  '任务奖励': '奖励文案，待文化顾问审核',
  '对话台词': 'NPC 台词，待文化顾问审核',
  '选项提示': '选项提示，待文化顾问审核',
  '选项标签': '选项标签/回复，待文化顾问审核',
  '收集物名称': '收集物名称，待文化顾问审核',
  '收集物描述': '收集物描述，待文化顾问审核',
};

function esc(s) {
  if (/[",\r\n]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

/** 在给定块文本中逐处查找 `prop: '...'` 并返回出现顺序（行号相对块起点）。 */
function findPropLines(blockLines, blockStart, prop) {
  const re = new RegExp(`\\b${prop}\\s*:\\s*'((?:[^'\\\\]|\\\\.)*)'`);
  const out = [];
  blockLines.forEach((raw, i) => {
    const m = raw.match(re);
    if (m) out.push({ line: blockStart + i + 1, text: unquote(m[1]) });
  });
  return out;
}

function unquote(s) {
  return s.replace(/\\'/g, "'");
}

const OPEN = '([{';
const CLOSE = ')]}';

function isClose(ch) { return CLOSE.includes(ch); }
function isOpen(ch) { return OPEN.includes(ch); }

/** 从 `export const NAME:` 行起，按括号深度找到块结束行（含）。 */
function blockRange(lines, start) {
  let depth = 0;
  let started = false;
  for (let i = start; i < lines.length; i++) {
    const line = lines[i];
    for (const ch of line) {
      if (isOpen(ch)) { depth += 1; started = true; }
      else if (isClose(ch)) { depth -= 1; }
    }
    if (started && depth === 0) return { start, end: i };
  }
  return { start, end: lines.length - 1 };
}

/** 提取单行中 `'...'` 字符串字面量（简单版：无嵌套单引号）。 */
function stringLiteral(line) {
  const m = line.match(/'((?:[^'\\]|\\.)*)'/);
  return m ? unquote(m[1]) : null;
}

function parseScenes(lines) {
  const rows = [];
  // CHECKIN_LABELS
  const chkStart = lines.findIndex((l) => /export const CHECKIN_LABELS/.test(l));
  if (chkStart >= 0) {
    const { end } = blockRange(lines, chkStart);
    for (let i = chkStart; i <= end; i++) {
      const m = lines[i].match(/^\s*(['"]?)([\w-]+)\1\s*:\s*'((?:[^'\\]|\\.)*)',?\s*$/);
      if (m) {
        rows.push({ id: `checkin-${m[2]}`, file: 'src/data/scenes.ts', line: i + 1, type: '打卡点提示名', text: unquote(m[3]), point: POINT_BY_TYPE['打卡点提示名'] });
      }
    }
  }
  // SCENES 卡片文案
  const scStart = lines.findIndex((l) => /export const SCENES/.test(l));
  if (scStart >= 0) {
    const { end } = blockRange(lines, scStart);
    let curId = '';
    let expectingId = false;
    for (let i = scStart; i <= end; i++) {
      const line = lines[i];
      if (line.trim() === '{' || /{\s*$/.test(line)) { expectingId = true; continue; }
      if (expectingId) {
        const m2 = line.match(/\bid:\s*'([^']+)'/);
        if (m2) { curId = m2[1]; expectingId = false; }
        continue;
      }
      const idM = line.match(/\bid:\s*'([^']+)'/);
      if (idM && line.includes('{')) curId = idM[1];
      if (!curId) continue;
      const textM = line.match(/(title|subtitle|desc)\s*:\s*'((?:[^'\\]|\\.)*)',?\s*$/);
      if (textM) {
        rows.push({ id: `scene-${curId}-${textM[1]}`, file: 'src/data/scenes.ts', line: i + 1, type: `场景卡片-${textM[1]}`, text: unquote(textM[2]), point: POINT_BY_TYPE[`场景卡片-${textM[1]}`] });
      }
    }
  }
  return rows;
}

function parseQuests(lines) {
  const rows = [];
  const qsStart = lines.findIndex((l) => /export const QUESTS/.test(l));
  if (qsStart < 0) return rows;
  const { end } = blockRange(lines, qsStart);
  let curId = '';
  let expectingId = false;
  let inSteps = false;
  let hintSeq = 0;
  for (let i = qsStart; i <= end; i++) {
      const line = lines[i];
      if (line.trim() === '{' || /{\s*$/.test(line)) { expectingId = true; continue; }
      if (expectingId) {
        const m2 = line.match(/\bid:\s*'([^']+)'/);
        if (m2) { curId = m2[1]; expectingId = false; inSteps = false; hintSeq = 0; }
        continue;
      }
    const idM = line.match(/\bid:\s*'([^']+)'/);
    if (idM && line.includes('{')) { curId = idM[1]; inSteps = false; hintSeq = 0; continue; }
    if (!curId) continue;
    if (/steps\s*:\s*\[/.test(line)) { inSteps = true; continue; }
    if (/^\s*\],?\s*$/.test(line)) { inSteps = false; continue; }
    if (/^\s*\}/.test(line)) { curId = ''; continue; }
      if (inSteps) {
      const hM = line.match(/hint:\s*'((?:[^'\\]|\\.)*)'/);
      if (hM) { hintSeq += 1; rows.push({ id: `quest-${curId}-hint-L${i + 1}`, file: 'src/data/quests.ts', line: i + 1, type: '任务提示', text: unquote(hM[1]), point: POINT_BY_TYPE['任务提示'] }); }
      continue;
    }
    const tM = line.match(/title:\s*'((?:[^'\\]|\\.)*)',?\s*$/);
    if (tM) rows.push({ id: `quest-${curId}-title`, file: 'src/data/quests.ts', line: i + 1, type: '任务标题', text: unquote(tM[1]), point: POINT_BY_TYPE['任务标题'] });
    const rM = line.match(/reward:\s*'((?:[^'\\]|\\.)*)',?\s*$/);
    if (rM) rows.push({ id: `quest-${curId}-reward`, file: 'src/data/quests.ts', line: i + 1, type: '任务奖励', text: unquote(rM[1]), point: POINT_BY_TYPE['任务奖励'] });
  }
  return rows;
}

/** 在对话条目块内查找文本属性所在行。 */
function dialogPropLines(block, blockStart, prop) {
  return findPropLines(block, blockStart, prop);
}

function parseNpc(lines) {
  const rows = [];
  const dStart = lines.findIndex((l) => /export const DIALOGS/.test(l));
  if (dStart < 0) return rows;
  const { end } = blockRange(lines, dStart);
  // 逐条对话条目：从 `key: {` 开始，按大括号深度结束
  let i = dStart;
  while (i <= end) {
    const entryStartM = lines[i].match(/^\s*(['"]?)([\w-]+)\1\s*:\s*\{/);
    if (!entryStartM) { i += 1; continue; }
    const key = entryStartM[2];
    const { end: entryEnd } = blockRange(lines, i);
    const block = lines.slice(i, entryEnd + 1);
    // prompt
    for (const { line, text } of dialogPropLines(block, i, 'prompt')) {
      rows.push({ id: `dialog-${key}-prompt`, file: 'src/data/npc.ts', line, type: '选项提示', text, point: POINT_BY_TYPE['选项提示'] });
    }
    // lines 文本
    let seq = 0;
    for (const { line, text } of dialogPropLines(block, i, 'text')) { seq += 1; rows.push({ id: `dialog-${key}-line-${seq}`, file: 'src/data/npc.ts', line, type: '对话台词', text, point: POINT_BY_TYPE['对话台词'] }); }
    // options 标签（仅 label；reply 不单独导出）
    let optSeq = 0;
    for (const { line, text } of dialogPropLines(block, i, 'label')) { optSeq += 1; rows.push({ id: `dialog-${key}-opt-L${line}`, file: 'src/data/npc.ts', line, type: '选项标签', text, point: POINT_BY_TYPE['选项标签'] }); }
    i = entryEnd + 1;
  }
  // COLLECT_INFO
  const cStart = lines.findIndex((l) => /export const COLLECT_INFO/.test(l));
  if (cStart >= 0) {
    const { end: cend } = blockRange(lines, cStart);
    let j = cStart;
    while (j <= cend) {
      const em = lines[j].match(/^\s*(['"]?)([\w-]+)\1\s*:\s*\{/);
      if (!em) { j += 1; continue; }
      const ckey = em[2];
      const { end: cend2 } = blockRange(lines, j);
      const cblock = lines.slice(j, cend2 + 1);
      const name = findPropLines(cblock, j, 'name');
      const flavor = findPropLines(cblock, j, 'flavor');
      if (name[0]) rows.push({ id: `collect-${ckey}-name`, file: 'src/data/npc.ts', line: name[0].line, type: '收集物名称', text: name[0].text, point: POINT_BY_TYPE['收集物名称'] });
      if (flavor[0]) rows.push({ id: `collect-${ckey}-flavor`, file: 'src/data/npc.ts', line: flavor[0].line, type: '收集物描述', text: flavor[0].text, point: POINT_BY_TYPE['收集物描述'] });
      j = cend2 + 1;
    }
  }
  return rows;
}

function parseFile(file) {
  const text = fs.readFileSync(path.join(SRC, file), 'utf8');
  const lines = text.split('\n');
  const rows = [];
  if (file === 'scenes.ts') rows.push(...parseScenes(lines));
  if (file === 'quests.ts') rows.push(...parseQuests(lines));
  if (file === 'npc.ts') rows.push(...parseNpc(lines));
  return rows;
}

const allRows = [];
for (const f of ['scenes.ts', 'quests.ts', 'npc.ts']) allRows.push(...parseFile(f));

const outLines = [HEADER, ...allRows.map((r) => [esc(r.id), esc(r.file), String(r.line), esc(r.type), esc(r.text), esc(r.point), '', ''].join(','))];
fs.writeFileSync(OUT, outLines.join('\n') + '\n', 'utf8');
console.log(`写入 ${OUT}：${allRows.length} 行（含表头 1 行）`);
