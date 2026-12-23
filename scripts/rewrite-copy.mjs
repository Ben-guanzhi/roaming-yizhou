#!/usr/bin/env node
/**
 * 文化审核文案回写脚本（WP5 任务 3，改进版）。
 *
 * 用法：
 *   node scripts/rewrite-copy.mjs --csv docs/cultural-review-full.csv --dry-run
 *   node scripts/rewrite-copy.mjs --csv docs/cultural-review-full.csv --apply
 *
 * 改进：
 *   - 按原文内容匹配（不依赖行号）：在文件中搜索原文字符串，定位到具体行。
 *   - 自动备份：--apply 前创建 .bak 备份文件（同目录，.bak 后缀）。
 *   - diff 预览：dry-run 模式显示 - 原文 / + 替换稿。
 *
 * 红线（C1）：
 *   - 只替换文案字符串，不改步序、判定参数、QuestStep 结构。
 *   - 仅当 CSV 的"替换稿"列非空时才替换。
 */

import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2);
const csvPath = getArg('--csv') || 'docs/cultural-review-full.csv';
const dryRun = args.includes('--dry-run');
const apply = args.includes('--apply');

if (!dryRun && !apply) {
  console.error('请指定 --dry-run 或 --apply');
  process.exit(1);
}

function getArg(flag) {
  const idx = args.indexOf(flag);
  return idx >= 0 && idx + 1 < args.length ? args[idx + 1] : null;
}

function parseCSV(text) {
  const rows = [];
  const lines = text.split(/\r?\n/);
  let header = null;
  for (const line of lines) {
    if (!line.trim()) continue;
    const fields = parseCSVLine(line);
    if (!header) { header = fields; continue; }
    const row = {};
    header.forEach((h, i) => { row[h] = fields[i] ?? ''; });
    rows.push(row);
  }
  return { header, rows };
}

function parseCSVLine(line) {
  const fields = [];
  let cur = '';
  let inQuote = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuote) {
      if (ch === '"' && line[i + 1] === '"') { cur += '"'; i++; }
      else if (ch === '"') { inQuote = false; }
      else { cur += ch; }
    } else {
      if (ch === '"') { inQuote = true; }
      else if (ch === ',') { fields.push(cur); cur = ''; }
      else { cur += ch; }
    }
  }
  fields.push(cur);
  return fields;
}

const csvText = fs.readFileSync(csvPath, 'utf8');
const { header, rows } = parseCSV(csvText);

// 按文件分组，仅处理"替换稿"非空的行
const byFile = {};
for (const row of rows) {
  const replacement = (row['替换稿'] || '').trim();
  if (!replacement) continue;
  const file = row['文件'];
  if (!byFile[file]) byFile[file] = [];
  byFile[file].push(row);
}

let totalChanges = 0;
let totalSkipped = 0;

for (const [file, fileRows] of Object.entries(byFile)) {
  const fullPath = path.resolve(file);
  if (!fs.existsSync(fullPath)) {
    console.error(`文件不存在: ${file}`);
    continue;
  }
  const content = fs.readFileSync(fullPath, 'utf8');
  const lines = content.split('\n');
  const newLines = [...lines];
  const diffs = [];

  for (const row of fileRows) {
    const original = row['原文'];
    const replacement = row['替换稿'].trim();
    const csvLineNo = parseInt(row['行号'], 10);

    // 按原文内容匹配：优先使用行号，失败则全文件搜索
    let idx = -1;
    if (csvLineNo > 0 && csvLineNo <= lines.length && lines[csvLineNo - 1].includes(original)) {
      idx = csvLineNo - 1;
    } else {
      // 全文件搜索原文
      for (let i = 0; i < lines.length; i++) {
        if (lines[i].includes(original)) {
          idx = i;
          break;
        }
      }
    }

    if (idx < 0) {
      console.warn(`[${row['id']}] 原文未在 ${file} 找到，跳过`);
      totalSkipped++;
      continue;
    }

    const line = lines[idx];
    const newLine = line.replace(original, replacement);
    newLines[idx] = newLine;
    diffs.push({ id: row['id'], lineNo: idx + 1, old: line.trim(), new: newLine.trim() });
    totalChanges++;
  }

  if (diffs.length === 0) continue;

  console.log(`\n=== ${file} (${diffs.length} 处变更) ===`);
  for (const d of diffs) {
    console.log(`  [${d.id}] L${d.lineNo}:`);
    console.log(`    - ${d.old}`);
    console.log(`    + ${d.new}`);
  }

  if (apply) {
    // 自动备份
    const backupPath = fullPath + '.bak';
    fs.writeFileSync(backupPath, content, 'utf8');
    console.log(`  → 备份已创建: ${backupPath}`);
    // 写入
    fs.writeFileSync(fullPath, newLines.join('\n'), 'utf8');
    console.log(`  → 已写入 ${file}`);
  }
}

console.log(`\n总计：${totalChanges} 处变更，${totalSkipped} 处跳过。`);
if (dryRun) {
  console.log('（dry-run 模式，未修改文件。使用 --apply 实际写入。）');
}
if (apply && totalChanges > 0) {
  console.log('（已创建 .bak 备份文件，可用 git diff 检查变更。）');
}
