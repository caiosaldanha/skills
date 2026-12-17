import { join } from 'node:path';
import { recordPath, removeAndPrune, validateGenericDir, writeFileEnsured } from './fs-utils.ts';
import { passthrough } from './skill-folder.ts';
import type { Adapter, Target } from './types.ts';

export const DEFAULT_GENERIC_DIR = 'ai-skills';

const fileFor = (id: string, target: Target) =>
  join(target.dir, validateGenericDir(target.genericDir ?? DEFAULT_GENERIC_DIR, target.dir), `${id}.md`);

/** Fallback for unlisted assistants: the source markdown, untransformed, into a user-named directory. */
export const generic: Adapter = {
  id: 'generic',
  label: 'Generic (plain markdown into a directory you choose)',
  modes: [
    {
      id: 'markdown',
      label: 'Plain markdown file',
      scopes: { project: '<dir>/<id>.md' },
      paths: (skill, target) => [fileFor(skill.id, target)],
      async write(skill, target) {
        if (target.scope !== 'project') throw new Error('generic supports project scope only');
        const file = fileFor(skill.id, target);
        await writeFileEnsured(file, await passthrough(skill));
        return { writtenPaths: [recordPath(target.dir, file)] };
      },
      async remove(skill, target) {
        await removeAndPrune(fileFor(skill.id, target), target.dir);
      },
    },
  ],
};
