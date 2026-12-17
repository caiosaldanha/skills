# Skills

Welcome to my shared skills!

## Install

Pick skills, assistants, and scope interactively:

```sh
npx caio-saldanha-skills
```

Or pass every choice as a flag:

```sh
npx caio-saldanha-skills add --assistant claude-code,cursor,codex,opencode --scope project --skills arch-decision-record,arch-diagrams-mermaid
npx caio-saldanha-skills update      # re-sync installed copies after upgrading the package
npx caio-saldanha-skills remove      # remove installed skills (--skills, --assistant, --scope, or --all)
npx caio-saldanha-skills list        # show available skills by category
```

| Assistant | `--assistant` | Project scope | User scope (`--scope user`) |
|---|---|---|---|
| Claude Code | `claude-code` | `.claude/skills/<id>/SKILL.md` | `~/.claude/skills/<id>/SKILL.md` |
| Cursor | `cursor` | `.cursor/skills/<id>/SKILL.md` | `~/.cursor/skills/<id>/SKILL.md` |
| Codex CLI | `codex` | `.agents/skills/<id>/SKILL.md` | `~/.agents/skills/<id>/SKILL.md` |
| OpenCode | `opencode` | `.opencode/skills/<id>/SKILL.md` | `~/.config/opencode/skills/<id>/SKILL.md` |
| Anything else | `generic` | `<dir>/<id>.md` (`--generic-dir`) | — |

Alternate formats: `--mode codex=agents-md` / `--mode opencode=agents-md` adds a delimited block to `AGENTS.md`
(always-on instructions), and `--mode cursor=rule` writes `.cursor/rules/<id>.mdc`. Installs are recorded in
`.caio-saldanha-skills.lock.json` (in the project, or in your home directory for user scope), so `update` and
`remove` only touch what was installed. See [docs/adapter-notes.md](docs/adapter-notes.md) for why each format was chosen.

## Architecture
1. [Arch Diagrams Mermaid](architecture/arch-diagrams-mermaid.md) - Design, map, and generate software architecture diagrams in Mermaid
2. [Arch Decision Record](architecture/arch-decision-record.md) - Elicit, challenge, and document architecturally significant decisions as high-quality ADRs

## Contributing

Each top-level folder is a skill category, and each `.md` file directly inside it is a skill: plain markdown with
`name`, `description`, and `author` frontmatter. The CLI generates every assistant-specific file from these, so
never hand-maintain per-assistant copies. Tooling folders (`examples/`, `scripts/`, `src/`, `bin/`, `dist/`,
`docs/`, `test/`, dot-folders) are reserved in [src/reserved.ts](src/reserved.ts). Add any new tooling folder
there, or it will be read as a category.

- A new category needs a `## Category` section here and an entry in `package.json` → `files`. Tests fail without both.
- Every skill has examples under `examples/<category>/<skill>/`. `npm install` enables a pre-commit hook that blocks
  a commit changing a skill without changing its examples. See [examples/RUNBOOK.md](examples/RUNBOOK.md).
- Development needs Node.js ≥ 22.18 (TypeScript runs natively); the published CLI runs on Node.js ≥ 20.12.
  `npm test` builds and runs the unit and end-to-end suites.
- **Releasing updates:** bump `"version"` in `package.json` and publish a matching GitHub Release (e.g. `v0.2.0`);
  [.github/workflows/publish.yml](.github/workflows/publish.yml) runs the test suite and publishes to npm with provenance.
