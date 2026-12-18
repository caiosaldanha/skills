<p align="center">
  <img src="https://raw.githubusercontent.com/caiosaldanha/skills/main/docs/assets/hero-banner.svg" alt="Caio Saldanha — AI Skills for Software Architects &amp; Tech Professionals" width="100%" />
</p>

<p align="center">
  <a href="https://github.com/caiosaldanha/skills/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/caiosaldanha/skills/ci.yml?branch=main&amp;style=flat-square&amp;label=CI&amp;color=e0b93a&amp;labelColor=141414" alt="CI Status" /></a>
  <a href="https://www.npmjs.com/package/caio-saldanha-skills"><img src="https://img.shields.io/npm/v/caio-saldanha-skills?style=flat-square&amp;color=e0b93a&amp;labelColor=141414" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20.12-e0b93a?style=flat-square&amp;labelColor=141414" alt="Node.js >= 20.12" />
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-e0b93a?style=flat-square&amp;labelColor=141414" alt="MIT License" /></a>
  <a href="https://caiosaldanha.com"><img src="https://img.shields.io/badge/by-Caio%20Saldanha-e0b93a?style=flat-square&amp;labelColor=141414" alt="Caio Saldanha" /></a>
</p>

# AI Skills for Software Architects & Tech Professionals

Curated, opinionated AI assistant skills designed for **software architects, tech leads, staff engineers, and technology professionals**—by [Caio Saldanha](https://caiosaldanha.com).

Out of the box, AI coding assistants rush to generate code or validate the first idea you pitch. In real architecture and engineering leadership, the highest-leverage work happens *before* implementation: framing constraints, surfacing uncomfortable trade-offs, stress-testing decisions, and mapping system boundaries that teams and stakeholders can actually trust.

### Why use these skills?
- **A critical partner, not a yes-machine** — Runs structured discovery interviews, challenges unstated assumptions, and separates real architectural decisions (with explicit costs) from personal preferences.
- **One command, every AI assistant** — Install interactively or via flags into **Claude Code**, **Cursor**, **Codex CLI**, **OpenCode**, **Google Antigravity**, or plain Markdown.
- **Loaded on demand, zero context bloat** — Uses native `SKILL.md` Agent Skills by default so skill instructions load only when relevant, with optional always-on `AGENTS.md` or Cursor `.mdc` modes.
- **Safe, surgical updates & removal** — Tracks every installed path in `.caio-saldanha-skills.lock.json` so `update` and `remove` never touch your hand-written rules or unrelated skills.

---

## Quick Start

Pick skills, assistants, and scope interactively in any project (or globally across your machine):

```sh
npx caio-saldanha-skills
```

Or pass every choice directly via flags:

```sh
# Install all architecture skills for your assistants in the current project
npx caio-saldanha-skills add --assistant claude-code,cursor,codex,opencode,antigravity --scope project --skills arch-decision-record,arch-diagrams-mermaid

# Install globally (user scope) across all your repositories
npx caio-saldanha-skills add --assistant claude-code,cursor --scope user --skills all

# Keep installed copies synced, inspect available skills, or uninstall cleanly
npx caio-saldanha-skills update
npx caio-saldanha-skills list
npx caio-saldanha-skills remove
```

### Supported Assistants & Install Targets

| Assistant | `--assistant` | Project scope (default) | User scope (`--scope user`) | Alternate mode (`--mode`) |
|---|---|---|---|---|
| **Claude Code** | `claude-code` | `.claude/skills/<id>/SKILL.md` | `~/.claude/skills/<id>/SKILL.md` | — |
| **Cursor** | `cursor` | `.cursor/skills/<id>/SKILL.md` | `~/.cursor/skills/<id>/SKILL.md` | `cursor=rule` (`.cursor/rules/<id>.mdc`) |
| **Codex CLI** | `codex` | `.agents/skills/<id>/SKILL.md` | `~/.agents/skills/<id>/SKILL.md` | `codex=agents-md` (`AGENTS.md` block) |
| **OpenCode** | `opencode` | `.opencode/skills/<id>/SKILL.md` | `~/.config/opencode/skills/<id>/SKILL.md` | `opencode=agents-md` (`AGENTS.md` block) |
| **Google Antigravity** | `antigravity` | `.agents/skills/<id>/SKILL.md` | `~/.gemini/config/skills/<id>/SKILL.md` | — |
| **Any other tool** | `generic` | `<dir>/<id>.md` (`--generic-dir`) | — | — |

### Google Antigravity

```sh
npx caio-saldanha-skills add -a antigravity -s project --skills all -y
```

Open the project in Antigravity and type `/arch-decision-record` or `/arch-diagrams-mermaid`. Use `-s user` for all local projects. [Antigravity](https://antigravity.google/docs/skills) also reads the Codex skills directory. Register both with `-a codex,antigravity` to share one project copy. Removing either registration keeps the file available to both until the last registration is removed.

> [!TIP]
> In `agents-md` mode (`--mode codex=agents-md` or `--mode opencode=agents-md`), the CLI manages a self-contained `<!-- caio-saldanha-skills:<id>:start/end -->` block inside `AGENTS.md` without touching your team's surrounding instructions. See [docs/adapter-notes.md](docs/adapter-notes.md) for format details.

---

## Architecture

1. **[Arch Decision Record (`arch-decision-record`)](architecture/arch-decision-record.md)** — *Elicit, challenge, and document architecturally significant decisions as high-quality ADRs.*
   - **Who it's for:** Architects, tech leads, and engineers weighing structural choices, service boundaries, data stores, vendor dependencies, or cross-cutting NFRs (security, availability, compliance).
   - **How it behaves:** Filters trivial choices through a Scope Gate, runs a batched discovery interview, stress-tests weak rationales in a Challenge Gate before drafting, and supports **New Decisions**, **Retroactive Captures** (marking inferred history as `ASSUMPTION:`), and **Superseding ADRs**.
   - **Preview real output:** [Sample ADR output](examples/architecture/arch-decision-record/new-decision-order-db/output.md) · [Full interview transcript](examples/architecture/arch-decision-record/new-decision-order-db/transcript.md)

2. **[Arch Diagrams Mermaid (`arch-diagrams-mermaid`)](architecture/arch-diagrams-mermaid.md)** — *Design, map, and generate software architecture diagrams in Mermaid.*
   - **Who it's for:** Architects and engineers extracting existing architecture from single or multi-repo codebases, onboarding teams, or iteratively designing greenfield systems and RFC proposals.
   - **How it behaves:** Maps system context, C4 container/component views, trust boundaries, and runtime sequence flows in clean, render-ready Mermaid (`.mermaid` / Markdown) syntax.
   - **Preview real output:** [Sample architecture diagrams](examples/architecture/arch-diagrams-mermaid/greenfield-ticketing/output.md) · [Full design transcript](examples/architecture/arch-diagrams-mermaid/greenfield-ticketing/transcript.md)

---

## How It Works

```mermaid
flowchart LR
  SRC["Canonical Skills\n(architecture/*.md)"] --> CLI["npx caio-saldanha-skills\n(add · update · remove · list)"]
  CLI --> CC[".claude/skills/*/SKILL.md\nClaude Code"]
  CLI --> CU[".cursor/skills/*/SKILL.md\nCursor (+ .mdc rules)"]
  CLI --> CX[".agents/skills/*/SKILL.md\nAntigravity & Codex CLI (optional AGENTS.md for Codex)"]
  CLI --> OC[".opencode/skills/*/SKILL.md\nOpenCode (+ AGENTS.md)"]
  CLI --> LOCK[".caio-saldanha-skills.lock.json\nSafe tracking & clean uninstall"]
```

### Using a Skill Once Installed
After running `npx caio-saldanha-skills`, open your AI assistant in the project (or any project if installed with `--scope user`) and invoke a skill directly or ask naturally:
- **Slash / skill invocation:** `/arch-decision-record` or `/arch-diagrams-mermaid` (in assistants supporting slash skill triggers such as Claude Code).
- **Natural prompt:** *"Help me document an ADR for choosing between Postgres and DynamoDB for our order ledger"* or *"Analyze this repository and map its C4 container and checkout sequence diagrams in Mermaid."*

---

## Contributing

Each top-level folder is a skill category, and each `.md` file directly inside it is a skill: plain Markdown with `name`, `description`, and `author` YAML frontmatter. The CLI generates every assistant-specific file from these canonical sources, so never hand-maintain per-assistant copies.

Tooling folders (`examples/`, `scripts/`, `src/`, `bin/`, `dist/`, `docs/`, `test/`, and dot-folders) are reserved in [src/reserved.ts](src/reserved.ts). Add any new tooling folder there, or it will be read as a category.

- A new category needs a `## Category` section in this README and an entry in `package.json` → `files`. Tests fail without both.
- Every skill has scripted conversation examples under `examples/<category>/<skill>/`. `npm install` enables a pre-commit hook that blocks commits changing a skill without updating its examples. See [examples/RUNBOOK.md](examples/RUNBOOK.md).
- Development requires Node.js ≥ 22.18 (native TypeScript execution); the published CLI runs on Node.js ≥ 20.12. `npm test` builds and runs the full unit and end-to-end test suites.
- **Releasing updates:** bump `"version"` in `package.json` and publish a matching GitHub Release (e.g. `v0.2.0`); [.github/workflows/publish.yml](.github/workflows/publish.yml) runs the test suite and publishes to npm with provenance.

---

## Author & License

Created by **[Caio Saldanha](https://caiosaldanha.com)** — AI Architect & Executive AI Advisor.  
Released under the [MIT License](LICENSE).
