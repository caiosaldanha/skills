import { join } from 'node:path';
import { recordPath, removeAndPrune, renderFrontmatter, writeFileEnsured } from './fs-utils.ts';
import { skillFolderMode, specSkillMd } from './skill-folder.ts';
import type { Adapter, Mode, Target } from './types.ts';

const ruleFile = (id: string, target: Target) => join(target.dir, '.cursor', 'rules', `${id}.mdc`);

/** `.cursor/rules/<id>.mdc` "Apply Intelligently" rule. Cursor user rules are app-only, so project scope only. */
const ruleMode: Mode = {
  id: 'rule',
  label: 'Project rule (.cursor/rules/*.mdc)',
  scopes: { project: '.cursor/rules/<id>.mdc' },
  paths: (skill, target) => [ruleFile(skill.id, target)],
  async write(skill, target) {
    if (target.scope !== 'project') throw new Error('Cursor rules support project scope only');
    const file = ruleFile(skill.id, target);
    await writeFileEnsured(file, renderFrontmatter({ description: skill.description, alwaysApply: false }, skill.body));
    return { writtenPaths: [recordPath(target.dir, file)] };
  },
  async remove(skill, target) {
    await removeAndPrune(ruleFile(skill.id, target), target.dir);
  },
};

export const cursor: Adapter = {
  id: 'cursor',
  label: 'Cursor',
  modes: [
    skillFolderMode({
      roots: { project: () => '.cursor/skills', user: () => '.cursor/skills' },
      labels: { project: '.cursor/skills', user: '~/.cursor/skills' },
      render: specSkillMd,
    }),
    ruleMode,
  ],
};
