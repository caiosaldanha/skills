import { mkdir, readdir, rm, rmdir, writeFile } from 'node:fs/promises';
import { dirname, isAbsolute, relative, resolve, sep } from 'node:path';

export async function writeFileEnsured(path: string, content: string): Promise<void> {
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, content, 'utf8');
}

/** Delete `path` (if present), then remove now-empty parent directories up to, but not including, `stopAt`. */
export async function removeAndPrune(path: string, stopAt: string): Promise<void> {
  await rm(path, { force: true });
  await pruneEmptyDirs(dirname(path), stopAt);
}

/** True when `child` resolves strictly inside `parent` (case-insensitive on Windows). */
export function isSubpath(parent: string, child: string): boolean {
  const norm = (p: string) => (process.platform === 'win32' ? resolve(p).toLowerCase() : resolve(p));
  const rel = relative(norm(parent), norm(child));
  return rel !== '' && !rel.startsWith('..') && !isAbsolute(rel);
}

/** Validate a relative output directory for the generic adapter so it cannot escape `projectDir`. */
export function validateGenericDir(genericDir: string, projectDir = '.'): string {
  const trimmed = genericDir.trim();
  if (!trimmed || isAbsolute(trimmed) || /^[A-Za-z]:/.test(trimmed) || !isSubpath(projectDir, resolve(projectDir, trimmed))) {
    throw new Error(`invalid generic directory "${genericDir}": must be a non-empty relative path inside the project`);
  }
  return trimmed;
}

export async function pruneEmptyDirs(from: string, stopAt: string): Promise<void> {
  const stop = resolve(stopAt);
  let dir = resolve(from);
  while (isSubpath(stop, dir)) {
    const entries = await readdir(dir).catch(() => null);
    if (entries === null) {
      dir = dirname(dir);
      continue;
    }
    if (entries.length > 0) return;
    await rmdir(dir);
    dir = dirname(dir);
  }
}

/** Record form of a path: relative to `base` with '/' separators, or absolute when outside `base`. */
export function recordPath(base: string, path: string): string {
  const rel = relative(base, path);
  if (rel.startsWith('..') || isAbsolute(rel)) return path;
  return rel.split(sep).join('/');
}

/** YAML scalar: plain when unambiguous, JSON-quoted (a valid YAML double-quoted string) otherwise. */
export function yamlScalar(value: unknown): string {
  if (typeof value === 'string') {
    const plain =
      /^[A-Za-z0-9(][^\n]*$/.test(value) &&
      !/(:[\s]|[\s]#|:$)/.test(value) &&
      !/^(true|false|yes|no|on|off|null|~|[-+.\d][\d.eE+-]*)$/i.test(value) &&
      value.trim() === value;
    return plain ? value : JSON.stringify(value);
  }
  return JSON.stringify(value) ?? 'null';
}

/** Serialize a flat frontmatter object (scalars, plus one level of string maps) and body. */
export function renderFrontmatter(data: Record<string, unknown>, body: string): string {
  const lines = ['---'];
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
      lines.push(`${key}:`);
      for (const [k, v] of Object.entries(value)) lines.push(`  ${k}: ${yamlScalar(v)}`);
    } else {
      lines.push(`${key}: ${yamlScalar(value)}`);
    }
  }
  lines.push('---', '');
  return lines.join('\n') + body.replace(/\n*$/, '\n');
}
