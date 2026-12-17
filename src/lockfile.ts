import { readFile, rm } from 'node:fs/promises';
import { isAbsolute, join, resolve } from 'node:path';
import { isAdapterId, type AdapterId, type Scope } from './adapters/index.ts';
import { isSubpath, validateGenericDir, writeFileEnsured } from './adapters/fs-utils.ts';
import { SKILL_ID_PATTERN } from './manifest.ts';

export const LOCKFILE_NAME = '.caio-saldanha-skills.lock.json';
export const BLOCK_REF_MARKER = '#caio-saldanha-skills:';

export function splitRecordedPath(recorded: string): { file: string; blockSkillId?: string } {
  const idx = recorded.lastIndexOf(BLOCK_REF_MARKER);
  if (idx === -1) return { file: recorded };
  return { file: recorded.slice(0, idx), blockSkillId: recorded.slice(idx + BLOCK_REF_MARKER.length) };
}

export interface LockEntry {
  skillId: string;
  category: string;
  assistant: AdapterId;
  mode: string;
  scope: Scope;
  /** Relative to the lockfile's directory, '/'-separated; `file#block` for AGENTS.md blocks. */
  installedPath: string[];
  sourceHash: string;
  /** generic adapter only: output directory relative to the project. */
  genericDir?: string;
}

export interface Lockfile {
  version: 1;
  entries: LockEntry[];
}

/**
 * Project-scope installs are recorded in `<project>/.caio-saldanha-skills.lock.json`; user-scope installs in
 * `~/.caio-saldanha-skills.lock.json`, so `update`/`remove` never guess what they may touch.
 */
export const lockfilePath = (dir: string) => join(dir, LOCKFILE_NAME);

function failLockEntry(file: string, msg: string): never {
  throw new Error(`${file}: invalid lockfile entry (${msg})`);
}

function validateLockEntry(raw: unknown, dir: string, file: string): LockEntry {
  if (!raw || typeof raw !== 'object') failLockEntry(file, 'expected object');
  const e = raw as Record<string, unknown>;
  if (typeof e.skillId !== 'string' || !SKILL_ID_PATTERN.test(e.skillId)) {
    failLockEntry(file, `invalid skillId "${String(e.skillId)}"`);
  }
  if (typeof e.category !== 'string') failLockEntry(file, 'missing category');
  if (typeof e.assistant !== 'string' || !isAdapterId(e.assistant)) {
    failLockEntry(file, `unknown assistant "${String(e.assistant)}"`);
  }
  if (typeof e.mode !== 'string' || e.mode.length === 0) failLockEntry(file, 'missing mode');
  if (e.scope !== 'project' && e.scope !== 'user') failLockEntry(file, `invalid scope "${String(e.scope)}"`);
  if (typeof e.sourceHash !== 'string') failLockEntry(file, 'missing sourceHash');
  if (!Array.isArray(e.installedPath) || e.installedPath.length === 0) failLockEntry(file, 'missing installedPath');
  for (const p of e.installedPath) {
    if (typeof p !== 'string' || p.length === 0) failLockEntry(file, 'empty installedPath entry');
    const { file: relFile, blockSkillId } = splitRecordedPath(p);
    if (!relFile) failLockEntry(file, `malformed installedPath "${p}"`);
    if (blockSkillId !== undefined && !SKILL_ID_PATTERN.test(blockSkillId)) {
      failLockEntry(file, `invalid block marker in "${p}"`);
    }
    if (e.scope === 'project' && (isAbsolute(relFile) || /^[A-Za-z]:/.test(relFile) || !isSubpath(dir, resolve(dir, relFile)))) {
      failLockEntry(file, `project installedPath escapes project directory: "${p}"`);
    }
  }
  if (e.genericDir !== undefined) {
    if (typeof e.genericDir !== 'string') failLockEntry(file, 'genericDir must be a string');
    try {
      validateGenericDir(e.genericDir, dir);
    } catch (err) {
      failLockEntry(file, (err as Error).message);
    }
  }
  return e as unknown as LockEntry;
}

export async function readLockfile(dir: string): Promise<Lockfile> {
  const path = lockfilePath(dir);
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, entries: [] };
    throw err;
  }
  const lock = JSON.parse(text) as Lockfile;
  if (!lock || lock.version !== 1 || !Array.isArray(lock.entries)) {
    throw new Error(`${path}: unsupported lockfile format`);
  }
  return { version: 1, entries: lock.entries.map((e) => validateLockEntry(e, dir, path)) };
}

/** Writes the lockfile, or deletes it once nothing is installed. */
export async function writeLockfile(dir: string, lock: Lockfile): Promise<void> {
  if (lock.entries.length === 0) {
    await rm(lockfilePath(dir), { force: true });
    return;
  }
  const entries = [...lock.entries].sort(
    (a, b) => a.skillId.localeCompare(b.skillId) || a.assistant.localeCompare(b.assistant),
  );
  await writeFileEnsured(lockfilePath(dir), JSON.stringify({ version: 1, entries }, null, 2) + '\n');
}

export const sameInstall = (a: Pick<LockEntry, 'skillId' | 'assistant' | 'scope'>, b: typeof a) =>
  a.skillId === b.skillId && a.assistant === b.assistant && a.scope === b.scope;
