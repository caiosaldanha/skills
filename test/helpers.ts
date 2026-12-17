import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative, sep } from 'node:path';
import { after } from 'node:test';

const created: string[] = [];
after(() => {
  for (const dir of created) rmSync(dir, { recursive: true, force: true });
});

/** A fresh temp directory, removed when the test file finishes. Tests never touch this repo itself. */
export function tempDir(prefix = 'css-test-'): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  created.push(dir);
  return dir;
}

export function writeFiles(root: string, files: Record<string, string>): void {
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), content);
  }
}

/** Every file under `root` as { 'a/b.md': content }, for exact before/after comparisons. */
export function snapshot(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else out[relative(root, full).split(sep).join('/')] = readFileSync(full, 'utf8');
    }
  };
  walk(root);
  return out;
}

/** Every directory under `root` (so tests can assert empty folders were pruned too). */
export function dirs(root: string): string[] {
  const out: string[] = [];
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      if (!e.isDirectory()) continue;
      out.push(relative(root, join(dir, e.name)).split(sep).join('/'));
      walk(join(dir, e.name));
    }
  };
  walk(root);
  return out.sort();
}

export const FIXTURE_SKILL = `---
name: demo-skill
description: "Use this skill to demo things: it has a colon, and # a hash."
author: test author
tags:
  - alpha
  - beta
---

# Demo Skill

Do the demo.
`;

export const OTHER_SKILL = `---
name: other-skill
description: Another skill for tests.
author: test author
---

# Other Skill

Body of the other skill.
`;

/** A package-shaped fixture: one category with two skills plus reserved folders that must be ignored. */
export function fixturePackage(): string {
  const root = tempDir('css-pkg-');
  writeFiles(root, {
    'demo/demo-skill.md': FIXTURE_SKILL,
    'demo/other-skill.md': OTHER_SKILL,
    'examples/demo/demo-skill/basic/scenario.yaml': 'skill: demo/demo-skill.md\n',
    'src/not-a-skill.md': '---\nname: not-a-skill\ndescription: x\n---\n',
    'docs/also-not.md': '---\nname: also-not\ndescription: x\n---\n',
    '.github/workflows.md': 'nope',
    'README.md': '# readme',
  });
  return root;
}
