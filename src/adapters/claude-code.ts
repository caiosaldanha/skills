import { passthrough, skillFolderMode } from './skill-folder.ts';
import type { Adapter } from './types.ts';

export const claudeCode: Adapter = {
  id: 'claude-code',
  label: 'Claude Code',
  modes: [
    skillFolderMode({
      roots: { project: () => '.claude/skills', user: () => '.claude/skills' },
      labels: { project: '.claude/skills', user: '~/.claude/skills' },
      render: passthrough,
    }),
  ],
};
