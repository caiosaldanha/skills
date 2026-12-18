import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import matter from 'gray-matter';
import { ADAPTERS, getAdapter, getMode, type Scope, type Target } from '../src/adapters/index.ts';
import { loadManifest, SKILL_ID_PATTERN } from '../src/manifest.ts';
import { dirs, FIXTURE_SKILL, fixturePackage, snapshot, tempDir, writeFiles } from './helpers.ts';

const [demo] = loadManifest(fixturePackage());

const target = (scope: Scope, dir = tempDir(), extra: Partial<Target> = {}): Target => ({ scope, dir, env: {}, ...extra });
const read = (t: Target, rel: string) => readFileSync(join(t.dir, rel), 'utf8');

/** Expected output path (relative to the target dir) for every adapter/mode/scope combination. */
const EXPECTED: Record<string, Partial<Record<Scope, string>>> = {
  'claude-code/skill': { project: '.claude/skills/demo-skill/SKILL.md', user: '.claude/skills/demo-skill/SKILL.md' },
  'cursor/skill': { project: '.cursor/skills/demo-skill/SKILL.md', user: '.cursor/skills/demo-skill/SKILL.md' },
  'cursor/rule': { project: '.cursor/rules/demo-skill.mdc' },
  'codex/skill': { project: '.agents/skills/demo-skill/SKILL.md', user: '.agents/skills/demo-skill/SKILL.md' },
  'codex/agents-md': { project: 'AGENTS.md', user: '.codex/AGENTS.md' },
  'opencode/skill': { project: '.opencode/skills/demo-skill/SKILL.md', user: '.config/opencode/skills/demo-skill/SKILL.md' },
  'opencode/agents-md': { project: 'AGENTS.md', user: '.config/opencode/AGENTS.md' },
  'antigravity/skill': { project: '.agents/skills/demo-skill/SKILL.md', user: '.gemini/config/skills/demo-skill/SKILL.md' },
  'generic/markdown': { project: 'ai-skills/demo-skill.md' },
};

describe('every adapter mode', () => {
  it('has an expectation for each mode', () => {
    const modes = ADAPTERS.flatMap((a) => a.modes.map((m) => `${a.id}/${m.id}`)).sort();
    assert.deepEqual(modes, Object.keys(EXPECTED).sort());
  });

  for (const adapter of ADAPTERS) {
    for (const mode of adapter.modes) {
      for (const scope of ['project', 'user'] as const) {
        const expected = EXPECTED[`${adapter.id}/${mode.id}`][scope];
        if (!expected) {
          it(`${adapter.id}/${mode.id} rejects ${scope} scope`, async () => {
            assert.equal(mode.scopes[scope], undefined);
            await assert.rejects(mode.write(demo, target(scope)));
          });
          continue;
        }
        it(`${adapter.id}/${mode.id} (${scope}) writes ${expected}, then reverts cleanly`, async () => {
          const t = target(scope);
          writeFiles(t.dir, { 'keep.txt': 'unrelated' });
          const before = snapshot(t.dir);
          const { writtenPaths } = await mode.write(demo, t);
          assert.equal(writtenPaths.length, 1);
          assert.equal(writtenPaths[0].split('#')[0], expected);
          assert.ok(read(t, expected).includes('Do the demo.'));
          await mode.remove(demo, t);
          assert.deepEqual(snapshot(t.dir), before);
          assert.deepEqual(dirs(t.dir), []);
        });
      }
    }
  }
});

describe('output formats', () => {
  it('claude-code passes the source file through unchanged', async () => {
    const t = target('project');
    await getMode(getAdapter('claude-code')).write(demo, t);
    assert.equal(read(t, '.claude/skills/demo-skill/SKILL.md'), FIXTURE_SKILL);
  });

  it('generic writes the source file untransformed into the chosen directory', async () => {
    const t = target('project', tempDir(), { genericDir: 'docs/prompts' });
    const { writtenPaths } = await getMode(getAdapter('generic')).write(demo, t);
    assert.deepEqual(writtenPaths, ['docs/prompts/demo-skill.md']);
    assert.equal(read(t, 'docs/prompts/demo-skill.md'), FIXTURE_SKILL);
  });

  for (const id of ['cursor', 'codex', 'opencode', 'antigravity'] as const) {
    it(`${id} skill mode emits Agent Skills-spec frontmatter (strictest: OpenCode)`, async () => {
      const t = target('project');
      const { writtenPaths } = await getMode(getAdapter(id), 'skill').write(demo, t);
      const { data, content } = matter(read(t, writtenPaths[0]), {});
      assert.deepEqual(Object.keys(data).sort(), ['description', 'metadata', 'name']);
      assert.equal(data.name, 'demo-skill');
      assert.match(data.name, SKILL_ID_PATTERN);
      assert.equal(writtenPaths[0].split('/').at(-2), data.name, 'name must equal the folder name');
      assert.equal(data.description, demo.description);
      assert.deepEqual(data.metadata, { author: 'test author', tags: '["alpha","beta"]' });
      for (const v of Object.values(data.metadata)) assert.equal(typeof v, 'string');
      assert.equal(content.trim(), '# Demo Skill\n\nDo the demo.');
    });
  }

  it('cursor rule mode emits MDC frontmatter with alwaysApply false and no globs', async () => {
    const t = target('project');
    await getMode(getAdapter('cursor'), 'rule').write(demo, t);
    const { data } = matter(read(t, '.cursor/rules/demo-skill.mdc'), {});
    assert.deepEqual(data, { description: demo.description, alwaysApply: false });
  });

  it('codex agents-md honours $CODEX_HOME for user scope', async () => {
    const home = tempDir();
    const codexHome = join(tempDir(), 'custom-codex');
    const t = target('user', home, { env: { CODEX_HOME: codexHome } });
    const { writtenPaths } = await getMode(getAdapter('codex'), 'agents-md').write(demo, t);
    assert.equal(writtenPaths[0], `${join(codexHome, 'AGENTS.md')}#caio-saldanha-skills:demo-skill`);
    assert.ok(readFileSync(join(codexHome, 'AGENTS.md'), 'utf8').includes('Do the demo.'));
  });

  it('opencode honours $XDG_CONFIG_HOME for user scope', async () => {
    const home = tempDir();
    const xdg = join(home, 'xdg');
    const t = target('user', home, { env: { XDG_CONFIG_HOME: xdg } });
    const { writtenPaths } = await getMode(getAdapter('opencode'), 'skill').write(demo, t);
    assert.deepEqual(writtenPaths, ['xdg/opencode/skills/demo-skill/SKILL.md']);
  });

  it('agents-md warns when AGENTS.md outgrows the Codex 32 KiB limit', async () => {
    const t = target('project');
    const big = { ...demo, body: 'x'.repeat(33 * 1024) };
    const { warnings } = await getMode(getAdapter('codex'), 'agents-md').write(big, t);
    assert.match(warnings?.[0] ?? '', /32768 bytes/);
  });

  it('removing a skill folder keeps sibling skills and user files in the skills root', async () => {
    const t = target('project');
    writeFiles(t.dir, { '.claude/skills/mine/SKILL.md': 'my own skill' });
    const mode = getMode(getAdapter('claude-code'));
    await mode.write(demo, t);
    await mode.remove(demo, t);
    assert.deepEqual(snapshot(t.dir), { '.claude/skills/mine/SKILL.md': 'my own skill' });
  });
});
