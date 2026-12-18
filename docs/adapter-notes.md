# Adapter notes (Phase 0 research spikes)

Original four adapters verified **2026-09-18** against each vendor's current docs. Re-check these before changing an adapter.
Formats move fast: if something here stops being true, update the adapter in `src/adapters/`, never the CLI core.

## Summary

All five target assistants now load **Agent Skills** (a folder containing `SKILL.md` with `name` + `description`
frontmatter, body loaded on demand). That is a better fit than always-on instruction files for these general-purpose
skills, so every adapter defaults to its native skills directory. The plan's original targets are kept as alternate
**modes**, selectable per assistant (`--mode codex=agents-md`, `--mode cursor=rule`).

| Assistant | Default mode (`skill`) project / user | Alternate mode |
|---|---|---|
| Claude Code | `.claude/skills/<id>/SKILL.md` / `~/.claude/skills/<id>/SKILL.md` | — |
| Cursor | `.cursor/skills/<id>/SKILL.md` / `~/.cursor/skills/<id>/SKILL.md` | `rule`: `.cursor/rules/<id>.mdc` (project only) |
| Codex CLI | `.agents/skills/<id>/SKILL.md` / `~/.agents/skills/<id>/SKILL.md` | `agents-md`: block in `AGENTS.md` / `$CODEX_HOME/AGENTS.md` (default `~/.codex`) |
| OpenCode | `.opencode/skills/<id>/SKILL.md` / `~/.config/opencode/skills/<id>/SKILL.md` | `agents-md`: block in `AGENTS.md` / `~/.config/opencode/AGENTS.md` |
| Google Antigravity | `.agents/skills/<id>/SKILL.md` / `~/.gemini/config/skills/<id>/SKILL.md` | — |
| generic | `<dir>/<id>.md` (user-named dir, project only) | — |

## 1. Claude Code — https://code.claude.com/docs/en/skills

- Project: `.claude/skills/<skill-name>/SKILL.md`. Personal: `~/.claude/skills/<skill-name>/SKILL.md`.
- **Loose skill folders are discovered directly; no plugin manifest is needed.** A `plugin.json` is only required
  when distributing as a plugin (`<plugin>/skills/<name>/SKILL.md`).
- All frontmatter is optional (`description` recommended; `name` defaults to the directory name). Other documented
  fields: `when_to_use`, `allowed-tools`, `disable-model-invocation`, `paths`, `metadata`, `license`, … Unknown
  keys (our `author`) are tolerated, so the adapter passes frontmatter through unchanged, as planned.

## 2. Cursor — https://cursor.com/docs/context/rules , https://cursor.com/docs/context/skills

- **Skills are a stable feature.** Project: `.agents/skills/`, `.cursor/skills/`. User: `~/.agents/skills/`,
  `~/.cursor/skills/`. It also reads `.claude/skills/` and `.codex/skills/` for compatibility.
- Skill frontmatter: required `name` (must match the parent folder, lowercase/hyphens) and `description`;
  optional `paths`, `disable-model-invocation`, `icon`, `color`, `metadata`.
- Rules: `.cursor/rules/*.mdc` with `description`, `globs`, `alwaysApply`. `alwaysApply: false` + `description`
  and no `globs` = "Apply Intelligently". **User rules live only in the app (Customize → Rules); there is no
  filesystem location**, so `rule` mode is project-scope only. This was the plan's assumption.
- **Change from the plan:** the default is now `skill` (it gains user scope); `.mdc` stays available as `rule` mode.

## 3. Codex CLI — https://learn.chatgpt.com/docs/agent-configuration/agents-md , https://learn.chatgpt.com/docs/build-skills

- `AGENTS.md` still works: global `$CODEX_HOME/AGENTS.md` (default `~/.codex`), with `AGENTS.override.md` taking
  precedence. Project files are concatenated from the git root down to the cwd.
  **Codex stops adding files once it reaches 32 KiB** (`project_doc_max_bytes`).
- **Change from the plan:** Codex now has discrete per-skill files. Repo: `.agents/skills` (cwd up to the repo
  root). User: `$HOME/.agents/skills`. Admin: `/etc/codex/skills`. `name` and `description` are required.
- Why `skill` is the default: `AGENTS.md` is always-on, so every installed skill body counts toward the 32 KiB
  cap, and past the cap Codex drops content without telling you. Skills load their body on demand.
  `agents-md` mode is kept (and tested) for users who want always-on instructions.

## 4. OpenCode — https://opencode.ai/docs/rules/ , https://opencode.ai/docs/skills/

- Instructions: project `AGENTS.md` (falls back to `CLAUDE.md`), global `~/.config/opencode/AGENTS.md`, plus the
  `instructions` array in `opencode.json`.
- Skills — project: `.opencode/skills/`, `.claude/skills/`, `.agents/skills/` (walks up to the git worktree).
  Global: `~/.config/opencode/skills/`, `~/.claude/skills/`, `~/.agents/skills/`.
- **Strictest frontmatter of the four:** only `name`, `description`, `license`, `compatibility`, and `metadata`
  (string→string map). `name` must match `^[a-z0-9]+(-[a-z0-9]+)*$`, be 1–64 chars, and equal the directory
  name. `description` must be 1–1024 chars. The manifest enforces these limits for every skill, and the
  Codex/OpenCode/Cursor/Antigravity adapters move non-standard keys (e.g. `author`) into `metadata`.

## 5. Google Antigravity — https://antigravity.google/docs/skills

Use the current workspace path `.agents/skills` (singular `.agent` is legacy). Codex and Antigravity
share the same project file and format. The lockfile tracks each assistant separately.
For local user installs, `~/.gemini/config/skills` takes precedence over `~/.agents/skills`.
Remote sessions need committed project skills or personal skills uploaded to Antigravity.

## Cross-tool overlap (known, accepted)

Cursor and OpenCode also read `.claude/skills` and `.agents/skills`. Installing the same skill for several
assistants in one repo can therefore make one tool see it twice. The copies are byte-identical apart from
frontmatter shape, so this is harmless. For shared files, the CLI keeps the file until the last
registration is removed.

In `agents-md` mode, Codex and OpenCode share the project `AGENTS.md`. Both write the **same**
`<!-- caio-saldanha-skills:<id>:start/end -->` block, and the CLI reference-counts it via the lockfile: the block
is removed only after the last assistant using it is removed.
