/**
 * End-to-end: runs the built CLI (bin/cli.js -> dist/) as a subprocess against temp projects.
 * The package is copied into a temp dir (with a fixture category) so tests can edit skill sources like an upgrade.
 * Requires `npm run build` first (the `pretest` script does it).
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { before, describe, it } from 'node:test';
import { dirs, FIXTURE_SKILL, snapshot, tempDir, writeFiles } from './helpers.ts';

const repo = resolve(import.meta.dirname, '..');
let pkg: string;

before(() => {
  assert.ok(existsSync(join(repo, 'dist', 'cli.js')), 'run `npm run build` first');
  pkg = tempDir('css-e2e-pkg-');
  for (const entry of ['bin', 'dist', 'package.json']) cpSync(join(repo, entry), join(pkg, entry), { recursive: true });
  symlinkSync(join(repo, 'node_modules'), join(pkg, 'node_modules'), 'junction');
  writeFiles(pkg, { 'demo/demo-skill.md': FIXTURE_SKILL });
});

function cli(args: string[], home: string) {
  const r = spawnSync(process.execPath, [join(pkg, 'bin', 'cli.js'), ...args], {
    encoding: 'utf8',
    env: { ...process.env, HOME: home, USERPROFILE: home, CODEX_HOME: '', XDG_CONFIG_HOME: '', NO_COLOR: '1' },
  });
  return { code: r.status, out: r.stdout + r.stderr };
}

function project() {
  const dir = tempDir('css-e2e-proj-');
  const home = tempDir('css-e2e-home-');
  writeFiles(dir, { 'AGENTS.md': '# Team rules\n\nUse tabs.\n', 'README.md': '# app\n' });
  return { dir, home, before: snapshot(dir) };
}

const CASES = [
  { assistant: 'claude-code', args: [], file: '.claude/skills/demo-skill/SKILL.md' },
  { assistant: 'cursor', args: [], file: '.cursor/skills/demo-skill/SKILL.md' },
  { assistant: 'cursor', args: ['--mode', 'cursor=rule'], file: '.cursor/rules/demo-skill.mdc' },
  { assistant: 'codex', args: [], file: '.agents/skills/demo-skill/SKILL.md' },
  { assistant: 'codex', args: ['--mode', 'codex=agents-md'], file: 'AGENTS.md' },
  { assistant: 'opencode', args: [], file: '.opencode/skills/demo-skill/SKILL.md' },
  { assistant: 'opencode', args: ['--mode', 'opencode=agents-md'], file: 'AGENTS.md' },
  { assistant: 'antigravity', args: [], file: '.agents/skills/demo-skill/SKILL.md' },
  { assistant: 'generic', args: ['--generic-dir', 'prompts'], file: 'prompts/demo-skill.md' },
];

describe('cli end-to-end', () => {
  for (const c of CASES) {
    it(`add → remove for ${c.assistant} ${c.args.join(' ')}`.trim(), () => {
      const { dir, home, before } = project();
      const add = cli(['add', '-a', c.assistant, '--skills', 'demo-skill', '-C', dir, '-y', ...c.args], home);
      assert.equal(add.code, 0, add.out);
      const text = readFileSync(join(dir, c.file), 'utf8');
      assert.ok(text.includes('Do the demo.'));
      if (c.file === 'AGENTS.md') assert.ok(text.startsWith('# Team rules\n\nUse tabs.\n'), 'user content kept');
      assert.ok(existsSync(join(dir, '.caio-saldanha-skills.lock.json')));

      const rm = cli(['remove', '--skills', 'demo-skill', '-C', dir, '-y'], home);
      assert.equal(rm.code, 0, rm.out);
      assert.deepEqual(snapshot(dir), before);
      assert.deepEqual(dirs(dir), []);
    });
  }

  it('all five assistants: add, update after a source edit, remove', () => {
    const { dir, home, before } = project();
    const add = cli(['add', '--assistant', 'claude-code,cursor,codex,opencode,antigravity', '--scope', 'project', '--skills', 'demo-skill', '-C', dir, '-y'], home);
    assert.equal(add.code, 0, add.out);
    const files = CASES.filter((c) => c.args.length === 0).map((c) => c.file);
    for (const f of files) assert.ok(readFileSync(join(dir, f), 'utf8').includes('Do the demo.'), f);

    const src = join(pkg, 'demo', 'demo-skill.md');
    writeFileSync(src, FIXTURE_SKILL.replace('Do the demo.', 'Do the upgraded demo.'));
    try {
      const up = cli(['update', '-C', dir], home);
      assert.equal(up.code, 0, up.out);
      assert.match(up.out, /5 updated, 0 already current/);
      for (const f of files) assert.ok(readFileSync(join(dir, f), 'utf8').includes('Do the upgraded demo.'), f);
    } finally {
      writeFileSync(src, FIXTURE_SKILL);
    }

    const rm = cli(['remove', '--all', '-C', dir, '-y'], home);
    assert.equal(rm.code, 0, rm.out);
    assert.deepEqual(snapshot(dir), before);
  });

  for (const first of ['codex', 'antigravity']) {
    it(`keeps shared project skills after removing ${first} until the last owner leaves`, () => {
      const { dir, home, before } = project();
      const run = (...args: string[]) => {
        const result = cli([...args, '-C', dir, '-y'], home);
        assert.equal(result.code, 0, result.out);
      };
      run('add', '-a', 'codex,antigravity', '--skills', 'all');
      run('remove', '-a', first);
      assert.ok(readFileSync(join(dir, '.agents/skills/demo-skill/SKILL.md'), 'utf8').includes('Do the demo.'));
      run('remove', '--all');
      assert.deepEqual(snapshot(dir), before);
    });
  }

  it('user scope installs into the home directory and removes cleanly', () => {
    const { dir, home } = project();
    const add = cli(['add', '-a', 'claude-code,cursor,codex,opencode,antigravity', '-s', 'user', '--skills', 'all', '-C', dir, '-y'], home);
    assert.equal(add.code, 0, add.out);
    for (const f of [
      '.claude/skills/demo-skill/SKILL.md',
      '.cursor/skills/demo-skill/SKILL.md',
      '.agents/skills/demo-skill/SKILL.md',
      '.config/opencode/skills/demo-skill/SKILL.md',
      '.gemini/config/skills/demo-skill/SKILL.md',
      '.caio-saldanha-skills.lock.json',
    ]) {
      assert.ok(existsSync(join(home, f)), f);
    }
    assert.equal(cli(['remove', '--all', '-y', '-C', dir], home).code, 0);
    assert.deepEqual(snapshot(home), {});
  });

  it('list prints skills grouped by category', () => {
    const r = cli(['list'], tempDir());
    assert.equal(r.code, 0);
    assert.match(r.out, /^demo\n {2}demo-skill\n/m);
  });

  it('supports unprefixed --mode and remove --skills all', () => {
    const { dir, home, before } = project();
    const add = cli(['add', '-a', 'codex', '--mode', 'agents-md', '--skills', 'demo-skill', '-C', dir, '-y'], home);
    assert.equal(add.code, 0, add.out);
    assert.ok(readFileSync(join(dir, 'AGENTS.md'), 'utf8').includes('Do the demo.'));

    const rm = cli(['remove', '--skills', 'all', '-C', dir, '-y'], home);
    assert.equal(rm.code, 0, rm.out);
    assert.deepEqual(snapshot(dir), before);
  });

  it('fails with usage errors instead of prompting when non-interactive', () => {
    const home = tempDir();
    const missing = cli(['add', '--skills', 'demo-skill', '-y'], home);
    assert.equal(missing.code, 2);
    assert.match(missing.out, /--assistant is required/);
    assert.equal(cli(['add', '-a', 'nope', '--skills', 'demo-skill', '-y'], home).code, 2);
    assert.equal(cli(['add', '-a', 'codex', '--mode', 'bogus', '--skills', 'demo-skill', '-y'], home).code, 2);
    assert.equal(cli(['add', '-a', 'claude-code', '--mode', 'codex=bogus', '--skills', 'demo-skill', '-y'], home).code, 2);
    assert.equal(cli(['add', '-a', 'generic', '--generic-dir', '', '--skills', 'demo-skill', '-y'], home).code, 2);
    assert.equal(cli(['add', '-a', 'generic', '--generic-dir', '../escape', '--skills', 'demo-skill', '-y'], home).code, 2);
    assert.match(cli(['add', '-a', 'cursor', '-m', 'cursor=rule', '-s', 'user', '--skills', 'demo-skill', '-y'], home).out, /supports only: project/);
    assert.match(cli(['remove', '-y', '-C', tempDir()], home).out, /Nothing installed/);
    assert.equal(cli(['bogus'], home).code, 2);
  });
});
