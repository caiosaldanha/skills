import { readFile, rm } from 'node:fs/promises';
import type { Skill } from '../manifest.ts';
import { writeFileEnsured } from './fs-utils.ts';

/**
 * Manages one delimited block per skill inside an AGENTS.md file. Nothing outside the skill's own markers is
 * ever modified, so Codex and OpenCode (and the user) can share one AGENTS.md safely.
 */
export const blockMarkers = (id: string) => ({
  start: `<!-- caio-saldanha-skills:${id}:start -->`,
  end: `<!-- caio-saldanha-skills:${id}:end -->`,
});

/** Codex stops reading AGENTS.md content past this size (project_doc_max_bytes default). */
export const CODEX_AGENTS_MD_LIMIT = 32 * 1024;

export function renderBlock(skill: Skill): string {
  const { start, end } = blockMarkers(skill.id);
  const source = `${skill.category}/${skill.id}.md`;
  return [
    start,
    `<!-- Generated from ${source} by caio-saldanha-skills. Edits inside this block are overwritten on update. -->`,
    `## Skill: ${skill.id}`,
    '',
    `> ${skill.description.replace(/\s*\n\s*/g, ' ')}`,
    '',
    skill.body.trimEnd(),
    end,
  ].join('\n');
}

async function readOrEmpty(file: string): Promise<string> {
  try {
    return (await readFile(file, 'utf8')).replace(/\r\n/g, '\n');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return '';
    throw err;
  }
}

function findBlock(text: string, id: string): { start: number; end: number } | null {
  const markers = blockMarkers(id);
  const start = text.indexOf(markers.start);
  if (start === -1) return null;
  const endMarker = text.indexOf(markers.end, start);
  if (endMarker === -1) throw new Error(`AGENTS.md has a start marker for "${id}" but no end marker; fix it by hand`);
  return { start, end: endMarker + markers.end.length };
}

/** Insert or replace the skill's block. Returns the resulting file size in bytes. */
export async function writeAgentsMdBlock(file: string, skill: Skill): Promise<number> {
  const text = await readOrEmpty(file);
  const block = renderBlock(skill);
  const found = findBlock(text, skill.id);
  let next: string;
  if (found) {
    next = text.slice(0, found.start) + block + text.slice(found.end);
  } else if (text === '') {
    next = block + '\n';
  } else {
    next = (text.endsWith('\n') ? text : text + '\n') + '\n' + block + '\n';
  }
  await writeFileEnsured(file, next);
  return Buffer.byteLength(next);
}

/** Remove the skill's block, plus the blank-line separator added with it. Deletes the file if nothing else is left. */
export async function removeAgentsMdBlock(file: string, id: string): Promise<void> {
  const text = await readOrEmpty(file);
  const found = findBlock(text, id);
  if (!found) return;
  let { start, end } = found;
  if (text[end] === '\n') end++;
  if (start >= 2 && text.slice(start - 2, start) === '\n\n') start--;
  else if (start === 0 && text[end] === '\n') end++;
  const next = text.slice(0, start) + text.slice(end);
  if (next.trim() === '') await rm(file, { force: true });
  else await writeFileEnsured(file, next);
}
