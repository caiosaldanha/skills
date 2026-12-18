import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { install, installed, remove, update, type Context, type Selection } from '../src/core.ts';
import { LOCKFILE_NAME, readLockfile } from '../src/lockfile.ts';
import { loadManifest } from '../src/manifest.ts';
import { dirs, fixturePackage, snapshot, tempDir, writeFiles } from './helpers.ts';

const NATIVE_ASSISTANTS: Selection[] = [
  { assistant: 'claude-code', scope: 'project' },
  { assistant: 'cursor', scope: 'project' },
  { assistant: 'codex', scope: 'project' },
  { assistant: 'opencode', scope: 'project' },
  { assistant: 'antigravity', scope: 'project' },
];

function setup() {
  const pkg = fixturePackage();
  const ctx: Context = { projectDir: tempDir('css-proj-'), homeDir: tempDir('css-home-'), env: {} };
  writeFiles(ctx.projectDir, { 'AGENTS.md': '# Existing rules\n\nKeep me.\n', 'src/index.ts': 'export {};\n' });
  return { pkg, ctx, skills: loadManifest(pkg), before: snapshot(ctx.projectDir) };
}

describe('install', () => {
  it('writes every selected assistant and records each install in the lockfile', async () => {
    const { ctx, skills } = setup();
    const demo = skills.filter((s) => s.id === 'demo-skill');
    const { installed: done, skipped } = await install(ctx, demo, NATIVE_ASSISTANTS);
    assert.equal(skipped.length, 0);
    assert.equal(done.length, NATIVE_ASSISTANTS.length);
    const lock = await readLockfile(ctx.projectDir);
    assert.deepEqual(
      lock.entries.map((e) => [e.assistant, e.mode, e.scope, e.installedPath]),
      [
        ['antigravity', 'skill', 'project', ['.agents/skills/demo-skill/SKILL.md']],
        ['claude-code', 'skill', 'project', ['.claude/skills/demo-skill/SKILL.md']],
        ['codex', 'skill', 'project', ['.agents/skills/demo-skill/SKILL.md']],
        ['cursor', 'skill', 'project', ['.cursor/skills/demo-skill/SKILL.md']],
        ['opencode', 'skill', 'project', ['.opencode/skills/demo-skill/SKILL.md']],
      ],
    );
    for (const e of lock.entries) {
      assert.equal(e.skillId, 'demo-skill');
      assert.equal(e.category, 'demo');
      assert.equal(e.sourceHash, demo[0].sourceHash);
    }
  });

  it('keeps user-scope installs in a lockfile in the home directory', async () => {
    const { ctx, skills } = setup();
    await install(ctx, skills.slice(0, 1), [{ assistant: 'claude-code', scope: 'user' }]);
    assert.ok(existsSync(join(ctx.homeDir, '.claude/skills/demo-skill/SKILL.md')));
    assert.ok(existsSync(join(ctx.homeDir, LOCKFILE_NAME)));
    assert.ok(!existsSync(join(ctx.projectDir, LOCKFILE_NAME)));
    assert.equal((await installed(ctx)).length, 1);
  });

  it('refuses to overwrite a file it did not install, unless forced', async () => {
    const { ctx, skills } = setup();
    writeFiles(ctx.projectDir, { '.claude/skills/demo-skill/SKILL.md': 'hand-written' });
    const sel: Selection[] = [{ assistant: 'claude-code', scope: 'project' }];
    const first = await install(ctx, skills.slice(0, 1), sel);
    assert.equal(first.installed.length, 0);
    assert.match(first.skipped[0].reason, /already exists/);
    assert.equal(readFileSync(join(ctx.projectDir, '.claude/skills/demo-skill/SKILL.md'), 'utf8'), 'hand-written');

    const forced = await install(ctx, skills.slice(0, 1), sel, { force: true });
    assert.equal(forced.installed.length, 1);
    // Once recorded, re-installing is an idempotent overwrite, no --force needed.
    assert.equal((await install(ctx, skills.slice(0, 1), sel)).installed.length, 1);
  });

  it('keeps the previous mode when a hand-written skill blocks a switch', async () => {
    const { ctx, skills } = setup();
    const demo = skills.slice(0, 1);
    await install(ctx, demo, [{ assistant: 'codex', scope: 'project', mode: 'agents-md' }]);
    writeFiles(ctx.projectDir, { '.agents/skills/demo-skill/SKILL.md': 'hand-written' });
    const before = snapshot(ctx.projectDir);
    const result = await install(ctx, demo, [{ assistant: 'codex', scope: 'project' }]);
    assert.equal(result.skipped.length, 1);
    assert.deepEqual(snapshot(ctx.projectDir), before);
  });

  it('switching mode removes the previous copy', async () => {
    const { ctx, skills, before } = setup();
    const demo = skills.slice(0, 1);
    await install(ctx, demo, [{ assistant: 'codex', scope: 'project' }]);
    await install(ctx, demo, [{ assistant: 'codex', scope: 'project', mode: 'agents-md' }]);
    assert.ok(!existsSync(join(ctx.projectDir, '.agents')));
    assert.ok(readFileSync(join(ctx.projectDir, 'AGENTS.md'), 'utf8').includes('Do the demo.'));
    await remove(ctx, {});
    assert.deepEqual(snapshot(ctx.projectDir), before);
  });

  it('rejects a scope the mode does not support', async () => {
    const { ctx, skills } = setup();
    await assert.rejects(install(ctx, skills, [{ assistant: 'cursor', scope: 'user', mode: 'rule' }]), /does not support user scope/);
  });

  it('rejects empty, absolute, or escaping genericDir values', async () => {
    const { ctx, skills } = setup();
    for (const bad of ['', '   ', '..', '../outside', 'sub/../../outside', ctx.homeDir]) {
      await assert.rejects(
        install(ctx, skills.slice(0, 1), [{ assistant: 'generic', scope: 'project', genericDir: bad }]),
        /invalid generic directory/,
        `expected rejection for genericDir="${bad}"`,
      );
    }
  });
});

describe('lockfile security', () => {
  it('rejects tampered project lockfile entries attempting path traversal', async () => {
    const { ctx, skills } = setup();
    const victim = join(tempDir('css-victim-'), 'keep.txt');
    writeFileSync(victim, 'do not delete');

    for (const badEntry of [
      {
        skillId: 'demo-skill',
        category: 'demo',
        assistant: 'claude-code',
        mode: 'skill',
        scope: 'project',
        installedPath: ['../outside/SKILL.md'],
        sourceHash: 'abc',
      },
      {
        skillId: '../evil',
        category: 'demo',
        assistant: 'claude-code',
        mode: 'skill',
        scope: 'project',
        installedPath: ['.claude/skills/demo-skill/SKILL.md'],
        sourceHash: 'abc',
      },
      {
        skillId: 'demo-skill',
        category: 'demo',
        assistant: 'generic',
        mode: 'markdown',
        scope: 'project',
        genericDir: '../outside',
        installedPath: ['ai-skills/demo-skill.md'],
        sourceHash: 'abc',
      },
    ]) {
      writeFileSync(join(ctx.projectDir, LOCKFILE_NAME), JSON.stringify({ version: 1, entries: [badEntry] }));
      await assert.rejects(update(ctx, skills), /invalid lockfile entry/);
      await assert.rejects(remove(ctx, {}), /invalid lockfile entry/);
    }
    assert.equal(readFileSync(victim, 'utf8'), 'do not delete');
  });
});

describe('update', () => {
  it('refreshes every installed copy after the source skill is edited', async () => {
    const { pkg, ctx, skills } = setup();
    const selections: Selection[] = [
      ...NATIVE_ASSISTANTS,
      { assistant: 'generic', scope: 'project', genericDir: 'prompts' },
    ];
    await install(ctx, skills, selections);
    await install(ctx, skills, [{ assistant: 'codex', scope: 'user', mode: 'agents-md' }]);

    const noop = await update(ctx, skills);
    assert.equal(noop.updated.length, 0);
    assert.equal(noop.unchanged.length, skills.length * (selections.length + 1));

    const src = join(pkg, 'demo', 'demo-skill.md');
    writeFileSync(src, readFileSync(src, 'utf8').replace('Do the demo.', 'Do the NEW demo.'));
    const report = await update(ctx, loadManifest(pkg));
    assert.equal(report.updated.length, selections.length + 1, 'demo-skill project and user registrations');
    assert.ok(report.updated.every((o) => o.entry.skillId === 'demo-skill'));

    for (const e of report.updated) {
      const dir = e.entry.scope === 'project' ? ctx.projectDir : ctx.homeDir;
      const text = readFileSync(join(dir, e.entry.installedPath[0].split('#')[0]), 'utf8');
      assert.ok(text.includes('Do the NEW demo.'), e.entry.installedPath[0]);
      assert.ok(!text.includes('Do the demo.'), e.entry.installedPath[0]);
    }
    const lock = await readLockfile(ctx.projectDir);
    const newHash = loadManifest(pkg).find((s) => s.id === 'demo-skill')!.sourceHash;
    assert.ok(lock.entries.filter((e) => e.skillId === 'demo-skill').every((e) => e.sourceHash === newHash));
  });

  it('reports installs whose skill left the package, and remove still cleans them up', async () => {
    const { ctx, skills, before } = setup();
    await install(ctx, skills, [{ assistant: 'claude-code', scope: 'project' }]);
    const report = await update(ctx, skills.filter((s) => s.id !== 'other-skill'));
    assert.deepEqual(report.missing.map((e) => e.skillId), ['other-skill']);
    await remove(ctx, { skills: ['other-skill', 'demo-skill'] });
    assert.deepEqual(snapshot(ctx.projectDir), before);
  });
});

describe('remove', () => {
  it('reverts all native assistants, leaving the project byte-identical', async () => {
    const { ctx, skills, before } = setup();
    await install(ctx, skills, NATIVE_ASSISTANTS);
    const removed = await remove(ctx, {});
    assert.equal(removed.length, skills.length * NATIVE_ASSISTANTS.length);
    assert.deepEqual(snapshot(ctx.projectDir), before);
    assert.deepEqual(dirs(ctx.projectDir), ['src']);
  });

  it('keeps a shared AGENTS.md block until its last assistant is removed', async () => {
    const { ctx, skills, before } = setup();
    const demo = skills.slice(0, 1);
    await install(ctx, demo, [
      { assistant: 'codex', scope: 'project', mode: 'agents-md' },
      { assistant: 'opencode', scope: 'project', mode: 'agents-md' },
    ]);
    const agents = () => readFileSync(join(ctx.projectDir, 'AGENTS.md'), 'utf8');
    assert.equal(agents().split('caio-saldanha-skills:demo-skill:start').length, 2, 'one shared block');

    await remove(ctx, { assistants: ['codex'] });
    assert.ok(agents().includes('Do the demo.'), 'OpenCode still uses the block');
    await remove(ctx, { assistants: ['opencode'] });
    assert.deepEqual(snapshot(ctx.projectDir), before);
  });

  it('filters by skill, assistant, and scope', async () => {
    const { ctx, skills } = setup();
    await install(ctx, skills, NATIVE_ASSISTANTS);
    await install(ctx, skills, [{ assistant: 'claude-code', scope: 'user' }]);
    assert.equal((await remove(ctx, { skills: ['other-skill'], assistants: ['cursor'] })).length, 1);
    assert.equal((await remove(ctx, { scopes: ['user'] })).length, 2);
    assert.equal((await installed(ctx)).length, skills.length * NATIVE_ASSISTANTS.length - 1);
    assert.ok(!existsSync(join(ctx.homeDir, LOCKFILE_NAME)), 'empty lockfile is deleted');
  });
});
