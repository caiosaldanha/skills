import assert from 'node:assert/strict';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { blockMarkers, removeAgentsMdBlock, writeAgentsMdBlock } from '../src/adapters/agents-md.ts';
import { loadManifest } from '../src/manifest.ts';
import { fixturePackage, tempDir } from './helpers.ts';

const [demo, other] = loadManifest(fixturePackage());

describe('writeAgentsMdBlock / removeAgentsMdBlock', () => {
  for (const [label, original] of [
    ['a file ending in a newline', '# Rules\n\nBe kind.\n'],
    ['a file without a trailing newline', '# Rules\n\nBe kind.'],
    ['a file ending in a blank line', '# Rules\n\n'],
  ] as const) {
    it(`reverts ${label} without damaging user content`, async () => {
      const file = join(tempDir(), 'AGENTS.md');
      writeFileSync(file, original);
      await writeAgentsMdBlock(file, demo);
      const text = readFileSync(file, 'utf8');
      assert.ok(text.startsWith(original.trimEnd()));
      assert.ok(text.includes(blockMarkers('demo-skill').start) && text.includes(blockMarkers('demo-skill').end));
      assert.ok(text.includes('Do the demo.'));
      await removeAgentsMdBlock(file, 'demo-skill');
      const after = readFileSync(file, 'utf8');
      // A missing trailing newline is the only normalization allowed.
      assert.equal(after, original.endsWith('\n') ? original : original + '\n');
    });
  }

  it('creates the file when missing and deletes it when only its block was left', async () => {
    const file = join(tempDir(), 'AGENTS.md');
    await writeAgentsMdBlock(file, demo);
    assert.ok(existsSync(file));
    await removeAgentsMdBlock(file, 'demo-skill');
    assert.ok(!existsSync(file));
  });

  it('keeps blocks independent, in any removal order', async () => {
    for (const order of [['demo-skill', 'other-skill'], ['other-skill', 'demo-skill']]) {
      const file = join(tempDir(), 'AGENTS.md');
      const original = '# Team rules\n';
      writeFileSync(file, original);
      await writeAgentsMdBlock(file, demo);
      await writeAgentsMdBlock(file, other);
      writeFileSync(file, readFileSync(file, 'utf8') + '\n## Added by a human later\n');
      await removeAgentsMdBlock(file, order[0]);
      const mid = readFileSync(file, 'utf8');
      assert.ok(!mid.includes(blockMarkers(order[0]).start));
      assert.ok(mid.includes(blockMarkers(order[1]).start));
      await removeAgentsMdBlock(file, order[1]);
      assert.equal(readFileSync(file, 'utf8'), original + '\n## Added by a human later\n');
    }
  });

  it('replaces an existing block in place instead of appending', async () => {
    const file = join(tempDir(), 'AGENTS.md');
    writeFileSync(file, 'top\n');
    await writeAgentsMdBlock(file, demo);
    writeFileSync(file, readFileSync(file, 'utf8') + '\nbottom\n');
    await writeAgentsMdBlock(file, { ...demo, body: 'New body.\n' });
    const text = readFileSync(file, 'utf8');
    assert.equal(text.split(blockMarkers('demo-skill').start).length, 2);
    assert.ok(text.includes('New body.') && !text.includes('Do the demo.'));
    assert.ok(text.startsWith('top\n') && text.endsWith('\nbottom\n'));
  });

  it('refuses to guess when an end marker is missing', async () => {
    const file = join(tempDir(), 'AGENTS.md');
    writeFileSync(file, `x\n${blockMarkers('demo-skill').start}\nhalf a block\n`);
    await assert.rejects(writeAgentsMdBlock(file, demo), /no end marker/);
  });
});
