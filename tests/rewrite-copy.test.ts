import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { execFileSync } from 'child_process';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const SCRIPT = path.resolve('scripts/rewrite-copy.mjs');

function runScript(cwd: string, args: string[]): { stdout: string; code: number } {
  try {
    const stdout = execFileSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
    return { stdout, code: 0 };
  } catch (e: any) {
    return { stdout: e.stdout || '', code: e.status ?? 1 };
  }
}

describe('rewrite-copy', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rewrite-copy-'));
    // Create src/data dir and a source file
    fs.mkdirSync(path.join(tmpDir, 'src', 'data'), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), "export const X = '旧文案';\n", 'utf8');
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  function makeCsv(rows: string[]): string {
    const header = 'id,文件,行号,类型,原文,待核实点,顾问结论,替换稿';
    const csvPath = path.join(tmpDir, 'review.csv');
    fs.writeFileSync(csvPath, [header, ...rows].join('\n') + '\n', 'utf8');
    return csvPath;
  }

  it('dry-run 不修改文件', () => {
    const csvPath = makeCsv([
      'r1,src/data/scenes.ts,1,场景卡片-title,旧文案,待核实,,新文案',
    ]);
    const { code } = runScript(tmpDir, ['--csv', csvPath, '--dry-run']);
    expect(code).toBe(0);
    const content = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), 'utf8');
    expect(content).toContain('旧文案');
    expect(content).not.toContain('新文案');
    // No .bak created
    expect(fs.existsSync(path.join(tmpDir, 'src', 'data', 'scenes.ts.bak'))).toBe(false);
  });

  it('apply 替换原文并创建 .bak 备份', () => {
    const csvPath = makeCsv([
      'r1,src/data/scenes.ts,1,场景卡片-title,旧文案,待核实,,新文案',
    ]);
    const { code, stdout } = runScript(tmpDir, ['--csv', csvPath, '--apply']);
    expect(code).toBe(0);
    const content = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), 'utf8');
    expect(content).toContain('新文案');
    expect(content).not.toContain('旧文案');
    // .bak exists with original content
    const bak = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts.bak'), 'utf8');
    expect(bak).toContain('旧文案');
    expect(stdout).toContain('备份已创建');
  });

  it('原文缺失时警告跳过且不报错', () => {
    const csvPath = makeCsv([
      'r1,src/data/scenes.ts,1,场景卡片-title,不存在的文案,待核实,,新文案',
    ]);
    const { code, stdout } = runScript(tmpDir, ['--csv', csvPath, '--apply']);
    expect(code).toBe(0);
    const content = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), 'utf8');
    expect(content).toContain('旧文案'); // unchanged
    expect(stdout).toContain('1 处跳过');
  });

  it('行号失效时按原文全文匹配', () => {
    const csvPath = makeCsv([
      'r1,src/data/scenes.ts,999,场景卡片-title,旧文案,待核实,,新文案',
    ]);
    const { code } = runScript(tmpDir, ['--csv', csvPath, '--apply']);
    expect(code).toBe(0);
    const content = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), 'utf8');
    expect(content).toContain('新文案');
  });

  it('替换稿含逗号的 CSV 字段可被正确解析', () => {
    const csvPath = path.join(tmpDir, 'review.csv');
    const header = 'id,文件,行号,类型,原文,待核实点,顾问结论,替换稿';
    const row = 'r1,src/data/scenes.ts,1,场景卡片-title,旧文案,待核实,,"新文案，带逗号"';
    fs.writeFileSync(csvPath, [header, row].join('\n') + '\n', 'utf8');
    const { code } = runScript(tmpDir, ['--csv', csvPath, '--apply']);
    expect(code).toBe(0);
    const content = fs.readFileSync(path.join(tmpDir, 'src', 'data', 'scenes.ts'), 'utf8');
    expect(content).toContain('新文案，带逗号');
  });

  it('幂等：第二次 apply 无变更', () => {
    const csvPath = makeCsv([
      'r1,src/data/scenes.ts,1,场景卡片-title,旧文案,待核实,,新文案',
    ]);
    runScript(tmpDir, ['--csv', csvPath, '--apply']);
    // Second run: original no longer exists
    const { stdout } = runScript(tmpDir, ['--csv', csvPath, '--apply']);
    expect(stdout).toContain('总计：0 处变更');
  });

  it('无 --dry-run/--apply 时退出码非零', () => {
    const csvPath = makeCsv([]);
    const { code } = runScript(tmpDir, ['--csv', csvPath]);
    expect(code).not.toBe(0);
  });
});
