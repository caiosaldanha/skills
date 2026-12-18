import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { removeAgentsMdBlock } from './adapters/agents-md.ts';
import { isSubpath, recordPath, removeAndPrune } from './adapters/fs-utils.ts';
import { getAdapter, getMode, type AdapterId, type Scope, type Target } from './adapters/index.ts';
import { readLockfile, sameInstall, splitRecordedPath, writeLockfile, type LockEntry, type Lockfile } from './lockfile.ts';
import type { Skill } from './manifest.ts';

/** Install/update/remove logic with no UI, driven by the CLI and by tests. */

export interface Context {
  projectDir: string;
  homeDir: string;
  env?: NodeJS.ProcessEnv;
}

export interface Selection {
  assistant: AdapterId;
  scope: Scope;
  mode?: string;
  genericDir?: string;
}

export interface Filter {
  skills?: string[];
  assistants?: AdapterId[];
  scopes?: Scope[];
}

export interface Outcome {
  entry: LockEntry;
  warnings: string[];
}

export interface Skipped {
  skillId: string;
  assistant: AdapterId;
  scope: Scope;
  reason: string;
}

const dirFor = (ctx: Context, scope: Scope) => resolve(scope === 'project' ? ctx.projectDir : ctx.homeDir);

const targetFor = (ctx: Context, scope: Scope, genericDir?: string): Target => ({
  scope,
  dir: dirFor(ctx, scope),
  env: ctx.env,
  genericDir,
});

/** Lockfiles keyed by directory (project and home can coincide), loaded lazily and saved together. */
class Locks {
  private readonly cache = new Map<string, Lockfile>();
  private readonly ctx: Context;
  constructor(ctx: Context) {
    this.ctx = ctx;
  }

  async get(scope: Scope): Promise<Lockfile> {
    const dir = dirFor(this.ctx, scope);
    let lock = this.cache.get(dir);
    if (!lock) {
      lock = await readLockfile(dir);
      this.cache.set(dir, lock);
    }
    return lock;
  }

  async save(): Promise<void> {
    for (const [dir, lock] of this.cache) await writeLockfile(dir, lock);
  }
}

const matches = (e: LockEntry, f: Filter) =>
  (!f.skills?.length || f.skills.includes(e.skillId)) &&
  (!f.assistants?.length || f.assistants.includes(e.assistant)) &&
  (!f.scopes?.length || f.scopes.includes(e.scope));

/** Paths still recorded by entries other than `entry`, in the same lockfile. */
const pathsInUse = (lock: Lockfile, entry: LockEntry) =>
  new Set(lock.entries.filter((e) => e !== entry).flatMap((e) => e.installedPath));

/** Enough of a Skill for Mode.remove(), which only needs the id; works even if the skill left the package. */
const stubSkill = (e: LockEntry): Skill => ({
  id: e.skillId,
  category: e.category,
  name: e.skillId,
  description: '',
  filePath: '',
  body: '',
  frontmatter: {},
  sourceHash: e.sourceHash,
});

/**
 * Remove an entry's files from disk and drop it from the lockfile. Paths another entry still records (the shared
 * project SKILL.md or AGENTS.md block) are left in place until their last user is removed.
 */
async function uninstallEntry(ctx: Context, lock: Lockfile, entry: LockEntry): Promise<void> {
  const inUse = pathsInUse(lock, entry);
  lock.entries = lock.entries.filter((e) => e !== entry);
  if (entry.installedPath.every((p) => inUse.has(p))) return;
  const mode = getMode(getAdapter(entry.assistant), entry.mode);
  await mode.remove(stubSkill(entry), targetFor(ctx, entry.scope, entry.genericDir));
}

/** Delete one recorded path (a file, or `file#caio-saldanha-skills:<id>` block). */
async function removeRecordedPath(dir: string, recorded: string, scope: Scope): Promise<void> {
  const { file, blockSkillId } = splitRecordedPath(recorded);
  const abs = resolve(dir, file);
  if (scope === 'project' && !isSubpath(dir, abs)) {
    throw new Error(`refusing to modify path outside project directory: ${recorded}`);
  }
  if (blockSkillId) await removeAgentsMdBlock(abs, blockSkillId);
  else await removeAndPrune(abs, dir);
}

export async function install(
  ctx: Context,
  skills: Skill[],
  selections: Selection[],
  opts: { force?: boolean } = {},
): Promise<{ installed: Outcome[]; skipped: Skipped[] }> {
  const locks = new Locks(ctx);
  const installed: Outcome[] = [];
  const skipped: Skipped[] = [];

  for (const sel of selections) {
    const adapter = getAdapter(sel.assistant);
    const mode = getMode(adapter, sel.mode);
    if (!mode.scopes[sel.scope]) {
      throw new Error(`${adapter.label} (${mode.id} mode) does not support ${sel.scope} scope`);
    }
    const lock = await locks.get(sel.scope);
    const target = targetFor(ctx, sel.scope, sel.genericDir);

    for (const skill of skills) {
      const key = { skillId: skill.id, assistant: adapter.id, scope: sel.scope };
      const prior = lock.entries.find((e) => sameInstall(e, key));
      const switching = prior && (prior.mode !== mode.id || prior.genericDir !== sel.genericDir);
      if ((!prior || switching) && !opts.force) {
        const owned = new Set(lock.entries.flatMap((e) => e.installedPath));
        const clash = mode.paths(skill, target).find((p) => existsSync(p) && !owned.has(recordPath(target.dir, p)));
        if (clash) {
          skipped.push({ ...key, reason: `${clash} already exists and was not installed by caio-saldanha-skills (use --force to overwrite)` });
          continue;
        }
      }
      // Keep the existing install if the new destination is occupied.
      if (switching) await uninstallEntry(ctx, lock, prior);
      const result = await mode.write(skill, target);
      const entry: LockEntry = {
        ...key,
        category: skill.category,
        mode: mode.id,
        installedPath: result.writtenPaths,
        sourceHash: skill.sourceHash,
        ...(sel.genericDir !== undefined ? { genericDir: sel.genericDir } : {}),
      };
      lock.entries = lock.entries.filter((e) => !sameInstall(e, key));
      lock.entries.push(entry);
      installed.push({ entry, warnings: result.warnings ?? [] });
    }
  }
  await locks.save();
  return { installed, skipped };
}

export interface UpdateReport {
  updated: Outcome[];
  unchanged: LockEntry[];
  /** Entries whose skill is no longer in the package; left as-is (remove them explicitly). */
  missing: LockEntry[];
}

/** Re-run write() for every recorded install from the current source. */
export async function update(ctx: Context, skills: Skill[], filter: Filter = {}): Promise<UpdateReport> {
  const locks = new Locks(ctx);
  const report: UpdateReport = { updated: [], unchanged: [], missing: [] };
  const byId = new Map(skills.map((s) => [s.id, s]));

  for (const scope of ['project', 'user'] as const) {
    if (filter.scopes?.length && !filter.scopes.includes(scope)) continue;
    const lock = await locks.get(scope);
    for (const entry of lock.entries.filter((e) => e.scope === scope && matches(e, filter))) {
      const skill = byId.get(entry.skillId);
      if (!skill) {
        report.missing.push(entry);
        continue;
      }
      const target = targetFor(ctx, scope, entry.genericDir);
      const result = await getMode(getAdapter(entry.assistant), entry.mode).write(skill, target);
      const stale = entry.installedPath.filter((p) => !result.writtenPaths.includes(p));
      const inUse = pathsInUse(lock, entry);
      for (const p of stale) if (!inUse.has(p)) await removeRecordedPath(target.dir, p, scope);

      const changed = entry.sourceHash !== skill.sourceHash || stale.length > 0;
      entry.installedPath = result.writtenPaths;
      entry.sourceHash = skill.sourceHash;
      entry.category = skill.category;
      if (changed) report.updated.push({ entry, warnings: result.warnings ?? [] });
      else report.unchanged.push(entry);
    }
  }
  await locks.save();
  return report;
}

/** Remove every recorded install matching `filter`, reverting its files and lockfile entries. */
export async function remove(ctx: Context, filter: Filter): Promise<LockEntry[]> {
  const locks = new Locks(ctx);
  const removed: LockEntry[] = [];
  for (const scope of ['project', 'user'] as const) {
    if (filter.scopes?.length && !filter.scopes.includes(scope)) continue;
    const lock = await locks.get(scope);
    for (const entry of lock.entries.filter((e) => e.scope === scope && matches(e, filter))) {
      await uninstallEntry(ctx, lock, entry);
      removed.push(entry);
    }
  }
  await locks.save();
  return removed;
}

/** All recorded installs across the project and user lockfiles. */
export async function installed(ctx: Context): Promise<LockEntry[]> {
  const locks = new Locks(ctx);
  const project = (await locks.get('project')).entries.filter((e) => e.scope === 'project');
  const user = (await locks.get('user')).entries.filter((e) => e.scope === 'user');
  return [...project, ...user];
}
