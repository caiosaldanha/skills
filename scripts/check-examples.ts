/**
 * Keeps skills and their examples in sync, using the category-folder convention in src/reserved.ts.
 *
 *   node scripts/check-examples.ts --staged   # pre-commit: a staged skill change needs a staged change under
 *                                             # examples/<category>/<skill>/
 *   node scripts/check-examples.ts --all      # CI: every skill has >=1 complete scenario listed in RUNBOOK.md,
 *                                             # and no example folder is orphaned
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isCategoryDir } from '../src/reserved.ts';

const root = resolve(import.meta.dirname, '..');
const EXAMPLES = 'examples';

/** A skill file per the convention: `<category>/<id>.md`, exactly one level deep in a category folder. */
function skillOf(path: string): { category: string; id: string } | null {
  const parts = path.split('/');
  if (parts.length !== 2 || !parts[1].endsWith('.md') || !isCategoryDir(parts[0])) return null;
  return { category: parts[0], id: parts[1].slice(0, -3) };
}

function checkStaged(): string[] {
  const staged = execFileSync('git', ['diff', '--cached', '--name-only', '--no-renames', '--diff-filter=ACMRD'], {
    cwd: root,
    encoding: 'utf8',
  })
    .split(/\r?\n/)
    .filter(Boolean);
  const errors: string[] = [];
  for (const path of staged) {
    const skill = skillOf(path);
    if (!skill) continue;
    const prefix = `${EXAMPLES}/${skill.category}/${skill.id}/`;
    if (!staged.some((p) => p.startsWith(prefix))) {
      errors.push(`${path} changed, but nothing under ${prefix} is staged. Regenerate its examples (see ${EXAMPLES}/RUNBOOK.md).`);
    }
  }
  return errors;
}

async function checkAll(): Promise<{ errors: string[]; count: number }> {
  const { loadManifest } = await import('../src/manifest.ts');
  const errors: string[] = [];
  const skills = loadManifest(root);
  const runbookPath = join(root, EXAMPLES, 'RUNBOOK.md');
  const runbook = existsSync(runbookPath) ? readFileSync(runbookPath, 'utf8') : '';
  if (!runbook) errors.push(`${EXAMPLES}/RUNBOOK.md is missing`);

  for (const s of skills) {
    const dir = join(root, EXAMPLES, s.category, s.id);
    const scenarios = existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()) : [];
    if (scenarios.length === 0) errors.push(`${s.category}/${s.id}.md has no examples under ${EXAMPLES}/${s.category}/${s.id}/`);
    for (const sc of scenarios) {
      const rel = `${EXAMPLES}/${s.category}/${s.id}/${sc.name}`;
      const files = readdirSync(join(dir, sc.name));
      if (!files.includes('scenario.yaml')) errors.push(`${rel} has no scenario.yaml`);
      if (!files.some((f) => f.startsWith('output.'))) errors.push(`${rel} has no output.* (regenerate it)`);
      if (!runbook.includes(`${rel}/scenario.yaml`)) errors.push(`${EXAMPLES}/RUNBOOK.md has no row for ${rel}/scenario.yaml`);
    }
  }

  const ids = new Set(skills.map((s) => `${s.category}/${s.id}`));
  const examplesDir = join(root, EXAMPLES);
  for (const cat of existsSync(examplesDir) ? readdirSync(examplesDir, { withFileTypes: true }) : []) {
    if (!cat.isDirectory()) continue;
    for (const skill of readdirSync(join(examplesDir, cat.name), { withFileTypes: true })) {
      if (skill.isDirectory() && !ids.has(`${cat.name}/${skill.name}`)) {
        errors.push(`${EXAMPLES}/${cat.name}/${skill.name}/ has no matching skill ${cat.name}/${skill.name}.md`);
      }
    }
  }
  return { errors, count: skills.length };
}

const mode = process.argv[2];
if (mode !== '--staged' && mode !== '--all') {
  console.error('usage: node scripts/check-examples.ts --staged | --all');
  process.exit(2);
}
if (mode === '--staged') {
  const errors = checkStaged();
  for (const e of errors) console.error(`✗ ${e}`);
  if (errors.length) process.exit(1);
  console.log('examples check: ok');
} else {
  const { errors, count } = await checkAll();
  for (const e of errors) console.error(`✗ ${e}`);
  if (errors.length) process.exit(1);
  console.log(`examples check: ok (${count} skills)`);
}
