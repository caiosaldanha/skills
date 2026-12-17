import { join } from 'node:path';
import { agentsMdMode } from './agents-md-mode.ts';
import { skillFolderMode, specSkillMd } from './skill-folder.ts';
import type { Adapter, Target } from './types.ts';

const codexHome = (t: Target) => (t.env ?? process.env).CODEX_HOME || join(t.dir, '.codex');

export const codex: Adapter = {
  id: 'codex',
  label: 'Codex CLI',
  modes: [
    skillFolderMode({
      roots: { project: () => '.agents/skills', user: () => '.agents/skills' },
      labels: { project: '.agents/skills', user: '~/.agents/skills' },
      render: specSkillMd,
    }),
    agentsMdMode(
      { project: () => 'AGENTS.md', user: (t) => join(codexHome(t), 'AGENTS.md') },
      { project: 'AGENTS.md', user: '$CODEX_HOME/AGENTS.md (default ~/.codex)' },
    ),
  ],
};
