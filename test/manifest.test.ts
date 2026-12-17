import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { listCategories, loadManifest, ManifestError, PACKAGE_ROOT } from '../src/manifest.ts';
import { RESERVED_DIRS } from '../src/reserved.ts';
import { fixturePackage, tempDir, writeFiles } from './helpers.ts';

describe('manifest', () => {
  it('picks up skills in category folders and ignores reserved folders', () => {
    const root = fixturePackage();
    assert.deepEqual(listCategories(root), ['demo']);
    const skills = loadManifest(root);
    assert.deepEqual(
      skills.map((s) => [s.category, s.id]),
      [
        ['demo', 'demo-skill'],
        ['demo', 'other-skill'],
      ],
    );
    const demo = skills[0];
    assert.equal(demo.name, 'demo-skill');
    assert.equal(demo.description, 'Use this skill to demo things: it has a colon, and # a hash.');
    assert.equal(demo.author, 'test author');
    assert.equal(demo.body, '# Demo Skill\n\nDo the demo.\n');
    assert.deepEqual(demo.frontmatter.tags, ['alpha', 'beta']);
    assert.match(demo.sourceHash, /^[0-9a-f]{64}$/);
    assert.equal(demo.filePath, join(root, 'demo', 'demo-skill.md'));
  });

  it('ignores nested files and non-markdown files inside categories', () => {
    const root = tempDir();
    writeFiles(root, {
      'cat/ok.md': '---\nname: ok\ndescription: fine\n---\nbody\n',
      'cat/nested/deeper.md': '---\nname: deeper\ndescription: x\n---\n',
      'cat/notes.txt': 'x',
    });
    assert.deepEqual(loadManifest(root).map((s) => s.id), ['ok']);
  });

  it('hashes CRLF and LF sources identically', () => {
    const lf = tempDir();
    const crlf = tempDir();
    const text = '---\nname: ok\ndescription: fine\n---\nbody\n';
    writeFiles(lf, { 'cat/ok.md': text });
    writeFiles(crlf, { 'cat/ok.md': text.replace(/\n/g, '\r\n') });
    assert.equal(loadManifest(lf)[0].sourceHash, loadManifest(crlf)[0].sourceHash);
  });

  for (const [label, file, content] of [
    ['name mismatch', 'cat/ok.md', '---\nname: other\ndescription: x\n---\n'],
    ['missing description', 'cat/ok.md', '---\nname: ok\n---\n'],
    ['description over 1024 chars', 'cat/ok.md', `---\nname: ok\ndescription: ${'x'.repeat(1025)}\n---\n`],
    ['invalid id', 'cat/Bad_Name.md', '---\nname: Bad_Name\ndescription: x\n---\n'],
  ] as const) {
    it(`rejects ${label}`, () => {
      const root = tempDir();
      writeFiles(root, { [file]: content });
      assert.throws(() => loadManifest(root), ManifestError);
    });
  }

  it('rejects duplicate ids across categories', () => {
    const root = tempDir();
    writeFiles(root, {
      'a/same.md': '---\nname: same\ndescription: x\n---\n',
      'b/same.md': '---\nname: same\ndescription: x\n---\n',
    });
    assert.throws(() => loadManifest(root), /duplicate skill id/);
  });

  it('reserves the CLI tooling folders', () => {
    for (const d of ['examples', 'scripts', 'src', 'bin', 'dist', 'node_modules', '.github', '.git']) {
      assert.ok(RESERVED_DIRS.has(d), d);
    }
  });
});

describe('this repository', () => {
  it('loads every real skill', () => {
    const skills = loadManifest(PACKAGE_ROOT);
    assert.ok(skills.length >= 2);
    for (const s of skills) assert.ok(s.description.length > 0);
  });

  it('ships every category folder in the package.json files allowlist, and not examples/', () => {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { files: string[] };
    for (const category of listCategories(PACKAGE_ROOT)) {
      assert.ok(
        pkg.files.some((f) => f.split('/')[0] === category),
        `package.json "files" must include ${category}/ (new category?)`,
      );
    }
    assert.ok(!pkg.files.some((f) => /^(examples|scripts|src|test|docs)\b/.test(f)));
  });
});

describe('README', () => {
  it('has a ## section per category folder', () => {
    const readme = readFileSync(join(PACKAGE_ROOT, 'README.md'), 'utf8');
    for (const category of listCategories(PACKAGE_ROOT)) {
      const title = category.replace(/[-_]/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
      assert.match(readme, new RegExp(`^## ${title}$`, 'm'), `README needs "## ${title}"`);
    }
  });
});
