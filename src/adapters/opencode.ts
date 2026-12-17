import { join } from 'node:path';
import { agentsMdMode } from './agents-md-mode.ts';
import { skillFolderMode, specSkillMd } from './skill-folder.ts';
import type { Adapter, Target } from './types.ts';

const configDir = (t: Target) => join((t.env ?? process.env).XDG_CONFIG_HOME || join(t.dir, '.config'), 'opencode');

export const opencode: Adapter = {
  id: 'opencode',
  label: 'OpenCode',
  modes: [
    skillFolderMode({
      roots: { project: () => '.opencode/skills', user: (t) => join(configDir(t), 'skills') },
      labels: { project: '.opencode/skills', user: '~/.config/opencode/skills' },
      render: specSkillMd,
    }),
    agentsMdMode(
      { project: () => 'AGENTS.md', user: (t) => join(configDir(t), 'AGENTS.md') },
      { project: 'AGENTS.md', user: '~/.config/opencode/AGENTS.md' },
    ),
  ],
};
