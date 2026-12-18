import { antigravity } from './antigravity.ts';
import { claudeCode } from './claude-code.ts';
import { codex } from './codex.ts';
import { cursor } from './cursor.ts';
import { generic } from './generic.ts';
import { opencode } from './opencode.ts';
import type { Adapter, AdapterId, Mode } from './types.ts';

export type { Adapter, AdapterId, Mode, Scope, Target, WriteResult } from './types.ts';

export const ADAPTERS: readonly Adapter[] = [claudeCode, cursor, codex, opencode, antigravity, generic];

export function isAdapterId(id: string): id is AdapterId {
  return ADAPTERS.some((a) => a.id === id);
}

export function getAdapter(id: string): Adapter {
  const adapter = ADAPTERS.find((a) => a.id === id);
  if (!adapter) throw new Error(`unknown assistant "${id}"; expected one of: ${ADAPTERS.map((a) => a.id).join(', ')}`);
  return adapter;
}

export function getMode(adapter: Adapter, modeId?: string): Mode {
  if (!modeId) return adapter.modes[0];
  const mode = adapter.modes.find((m) => m.id === modeId);
  if (!mode) {
    throw new Error(`${adapter.id} has no mode "${modeId}"; expected one of: ${adapter.modes.map((m) => m.id).join(', ')}`);
  }
  return mode;
}
