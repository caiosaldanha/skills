import { readFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import type { Skill } from '../manifest.ts';
import { recordPath, removeAndPrune, renderFrontmatter, writeFileEnsured } from './fs-utils.ts';
import type { Mode, Scope, Target } from './types.ts';

/** Frontmatter keys the Agent Skills spec allows at top level (OpenCode rejects anything else). */
const SPEC_KEYS = new Set(['name', 'description', 'license', 'compatibility', 'metadata']);

const asString = (v: unknown): string => (typeof v === 'string' ? v : JSON.stringify(v));

/**
 * Agent Skills-spec frontmatter: name + description at top level; non-spec keys such as `author` move into
 * `metadata` as strings, the only shape every assistant accepts.
 */
export function specFrontmatter(skill: Skill): Record<string, unknown> {
  const out: Record<string, unknown> = { name: skill.id, description: skill.description };
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(skill.frontmatter)) {
    if (key === 'name' || key === 'description') continue;
    if (key === 'metadata' && value && typeof value === 'object' && !Array.isArray(value)) {
      for (const [k, v] of Object.entries(value)) metadata[k] = asString(v);
    } else if (SPEC_KEYS.has(key)) {
      out[key] = value;
    } else {
      metadata[key] = asString(value);
    }
  }
  if (Object.keys(metadata).length > 0) out.metadata = metadata;
  return out;
}

/** The source file verbatim (LF-normalized), for targets that accept any frontmatter. */
export async function passthrough(skill: Skill): Promise<string> {
  return (await readFile(skill.filePath, 'utf8')).replace(/\r\n/g, '\n');
}

export async function specSkillMd(skill: Skill): Promise<string> {
  return renderFrontmatter(specFrontmatter(skill), skill.body);
}

type RootFn = (target: Target) => string;

interface SkillFolderOptions {
  /** Skills root per scope: relative to target.dir (the project or home directory), or absolute. */
  roots: Partial<Record<Scope, RootFn>>;
  /** Human-readable form of each root, for prompts and `list`. */
  labels: Partial<Record<Scope, string>>;
  render: (skill: Skill) => Promise<string>;
}

/** Mode that writes `<root>/<id>/SKILL.md`. */
export function skillFolderMode({ roots, labels, render }: SkillFolderOptions): Mode {
  const fileFor = (skill: Skill, target: Target): string => {
    const root = roots[target.scope];
    if (!root) throw new Error(`scope "${target.scope}" is not supported by this mode`);
    return join(resolve(target.dir, root(target)), skill.id, 'SKILL.md');
  };
  const scopes: Mode['scopes'] = {};
  for (const scope of Object.keys(roots) as Scope[]) scopes[scope] = `${labels[scope]}/<id>/SKILL.md`;
  return {
    id: 'skill',
    label: 'Agent Skill (SKILL.md, loaded on demand)',
    scopes,
    paths: (skill, target) => [fileFor(skill, target)],
    async write(skill, target) {
      const file = fileFor(skill, target);
      await writeFileEnsured(file, await render(skill));
      return { writtenPaths: [recordPath(target.dir, file)] };
    },
    async remove(skill, target) {
      await removeAndPrune(fileFor(skill, target), target.dir);
    },
  };
}
