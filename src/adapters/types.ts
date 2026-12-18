import type { Skill } from '../manifest.ts';

export type AdapterId = 'claude-code' | 'cursor' | 'codex' | 'opencode' | 'antigravity' | 'generic';
export type Scope = 'project' | 'user';

/** Where a mode writes: the project directory (project scope) or the home directory (user scope). */
export interface Target {
  scope: Scope;
  dir: string;
  env?: NodeJS.ProcessEnv;
  /** Output directory for the generic adapter, relative to `dir`. */
  genericDir?: string;
}

export interface WriteResult {
  /** Paths relative to `target.dir` ('/'-separated), absolute when outside it; `file#block` for AGENTS.md blocks. */
  writtenPaths: string[];
  warnings?: string[];
}

/**
 * One way of installing a skill for an assistant. Adapters with a single output format have one mode;
 * Cursor/Codex/OpenCode also keep the plan's original formats as alternate modes (see docs/adapter-notes.md).
 */
export interface Mode {
  id: string;
  label: string;
  /** Human-readable path templates; a scope is unsupported when its key is absent. */
  scopes: Partial<Record<Scope, string>>;
  /** Absolute paths of whole files this mode owns for the skill (empty for self-delimited AGENTS.md blocks). */
  paths(skill: Skill, target: Target): string[];
  write(skill: Skill, target: Target): Promise<WriteResult>;
  remove(skill: Skill, target: Target): Promise<void>;
}

export interface Adapter {
  id: AdapterId;
  label: string;
  /** modes[0] is the default. */
  modes: readonly Mode[];
}
