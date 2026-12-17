/**
 * Top-level entries that are repo tooling, not skill categories.
 * Every other top-level directory is a category; every `.md` directly inside it is a skill.
 * Add any new tooling folder here, or it will be misread as a skill category.
 * Dot-prefixed directories (.git, .github, .githooks, .vscode, ...) are always reserved.
 */
export const RESERVED_DIRS: ReadonlySet<string> = new Set([
  'examples',
  'scripts',
  'src',
  'bin',
  'dist',
  'node_modules',
  'docs',
  'test',
  '.github',
  '.git',
]);

export function isCategoryDir(name: string): boolean {
  return !name.startsWith('.') && !RESERVED_DIRS.has(name);
}
