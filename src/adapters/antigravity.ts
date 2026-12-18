import { skillFolderMode, specSkillMd } from './skill-folder.ts';
import type { Adapter } from './types.ts';

export const antigravity: Adapter = {
  id: 'antigravity',
  label: 'Google Antigravity',
  modes: [
    skillFolderMode({
      roots: { project: () => '.agents/skills', user: () => '.gemini/config/skills' },
      labels: { project: '.agents/skills', user: '~/.gemini/config/skills' },
      render: specSkillMd,
    }),
  ],
};
