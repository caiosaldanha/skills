import { dirname, resolve } from 'node:path';
import { CODEX_AGENTS_MD_LIMIT, removeAgentsMdBlock, writeAgentsMdBlock } from './agents-md.ts';
import { pruneEmptyDirs, recordPath } from './fs-utils.ts';
import type { Mode, Scope, Target } from './types.ts';

/** Mode that manages one delimited block per skill in an AGENTS.md file. */
export function agentsMdMode(
  files: Partial<Record<Scope, (target: Target) => string>>,
  labels: Partial<Record<Scope, string>>,
): Mode {
  const fileFor = (target: Target): string => {
    const file = files[target.scope];
    if (!file) throw new Error(`scope "${target.scope}" is not supported by this mode`);
    return resolve(target.dir, file(target));
  };
  return {
    id: 'agents-md',
    label: 'Block in AGENTS.md (always-on instructions)',
    scopes: labels,
    paths: () => [],
    async write(skill, target) {
      const file = fileFor(target);
      const size = await writeAgentsMdBlock(file, skill);
      const warnings =
        size > CODEX_AGENTS_MD_LIMIT
          ? [`${file} is ${size} bytes; Codex ignores AGENTS.md content past ${CODEX_AGENTS_MD_LIMIT} bytes. Prefer skill mode.`]
          : undefined;
      return { writtenPaths: [`${recordPath(target.dir, file)}#caio-saldanha-skills:${skill.id}`], warnings };
    },
    async remove(skill, target) {
      const file = fileFor(target);
      await removeAgentsMdBlock(file, skill.id);
      await pruneEmptyDirs(dirname(file), target.dir);
    },
  };
}
