import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import matter from 'gray-matter';
import { isCategoryDir } from './reserved.ts';

export interface Skill {
  id: string;
  category: string;
  name: string;
  description: string;
  author?: string;
  filePath: string;
  body: string;
  /** All frontmatter keys as written in the source file. */
  frontmatter: Record<string, unknown>;
  /** sha256 of the LF-normalized source file. */
  sourceHash: string;
}

/** Agent Skills naming rule (strictest of the supported assistants; see docs/adapter-notes.md). */
export const SKILL_ID_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MAX_ID_LENGTH = 64;
const MAX_DESCRIPTION_LENGTH = 1024;

/** Package root: one level above this file in both `src/` and `dist/`. */
export const PACKAGE_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

export class ManifestError extends Error {}

export function listCategories(root: string = PACKAGE_ROOT): string[] {
  return readdirSync(root, { withFileTypes: true })
    .filter((e) => e.isDirectory() && isCategoryDir(e.name))
    .map((e) => e.name)
    .sort();
}

export function parseSkill(filePath: string, category: string): Skill {
  const raw = readFileSync(filePath, 'utf8').replace(/\r\n/g, '\n');
  // Passing an options object disables gray-matter's content cache, which returns shared mutable objects.
  const { data, content } = matter(raw, {});
  const id = basename(filePath, '.md');
  const fail = (msg: string): never => {
    throw new ManifestError(`${filePath}: ${msg}`);
  };

  if (!SKILL_ID_PATTERN.test(id) || id.length > MAX_ID_LENGTH) {
    fail(`file name "${id}" must be 1-${MAX_ID_LENGTH} chars matching ${SKILL_ID_PATTERN}`);
  }
  if (data.name !== id) fail(`frontmatter name "${data.name}" must equal the file name "${id}"`);
  const { description, author } = data;
  if (typeof description !== 'string' || description.trim() === '') fail('frontmatter description is required');
  if (description.length > MAX_DESCRIPTION_LENGTH) {
    fail(`description is ${description.length} chars; the limit is ${MAX_DESCRIPTION_LENGTH}`);
  }
  if (author !== undefined && typeof author !== 'string') fail('frontmatter author must be a string');

  return {
    id,
    category,
    name: id,
    description,
    author,
    filePath,
    body: content.replace(/^\n+/, ''),
    frontmatter: data,
    sourceHash: createHash('sha256').update(raw).digest('hex'),
  };
}

/** Scan every category folder under `root` and return all skills, sorted by category then id. */
export function loadManifest(root: string = PACKAGE_ROOT): Skill[] {
  const skills: Skill[] = [];
  for (const category of listCategories(root)) {
    const dir = join(root, category);
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isFile() && entry.name.endsWith('.md')) {
        skills.push(parseSkill(join(dir, entry.name), category));
      }
    }
  }
  skills.sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));

  const seen = new Map<string, Skill>();
  for (const s of skills) {
    const prior = seen.get(s.id);
    if (prior) throw new ManifestError(`duplicate skill id "${s.id}" in ${prior.filePath} and ${s.filePath}`);
    seen.set(s.id, s);
  }
  return skills;
}
