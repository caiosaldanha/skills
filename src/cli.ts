import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';
import { parseArgs, styleText } from 'node:util';
import * as p from '@clack/prompts';
import { validateGenericDir } from './adapters/fs-utils.ts';
import { DEFAULT_GENERIC_DIR } from './adapters/generic.ts';
import { ADAPTERS, getAdapter, getMode, isAdapterId, type Adapter, type AdapterId, type Mode, type Scope } from './adapters/index.ts';
import { install, installed, remove, update, type Context, type Filter, type Selection } from './core.ts';
import type { LockEntry } from './lockfile.ts';
import { loadManifest, PACKAGE_ROOT, type Skill } from './manifest.ts';

const BIN = 'caio-saldanha-skills';

const HELP = `Usage: npx ${BIN} [command] [options]

Commands:
  add, init           Install skills (default command; interactive unless all choices are given)
  update              Rewrite every installed skill from the current package source
  remove, uninstall   Remove installed skills recorded in the lockfile
  list                List available skills by category

Options:
  -a, --assistant <ids>   ${ADAPTERS.map((a) => a.id).join(', ')} (comma-separated)
  -s, --scope <scope>     project | user, or per assistant: claude-code=user,cursor=project
  -m, --mode <modes>      Per assistant: codex=agents-md,opencode=agents-md,cursor=rule
      --skills <ids>      Skill ids (comma-separated), or "all"
      --generic-dir <dir> Output directory for the generic assistant (default: ${DEFAULT_GENERIC_DIR})
  -C, --dir <path>        Target project directory (default: current directory)
      --all               remove: remove every recorded install
  -f, --force             add: overwrite files not installed by ${BIN}
  -y, --yes               Never prompt; use defaults for anything not given
  -h, --help              Show this help
  -v, --version           Show the version

Examples:
  npx ${BIN}
  npx ${BIN} add --assistant claude-code,cursor --scope project --skills arch-decision-record
  npx ${BIN} add -a codex -m codex=agents-md --skills all -y
  npx ${BIN} remove --skills arch-decision-record -y
`;

class UsageError extends Error {}

const list = (v?: string) => (v ? [...new Set(v.split(',').map((s) => s.trim()).filter(Boolean))] : []);

function cliGetAdapter(id: string): Adapter {
  try {
    return getAdapter(id);
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
}

function cliGetMode(adapter: Adapter, modeId?: string): Mode {
  try {
    return getMode(adapter, modeId);
  } catch (err) {
    throw new UsageError((err as Error).message);
  }
}

/** Parse `project` or `codex=user,cursor=project` into a per-assistant map (key '*' = all). */
function perAssistant(value: string | undefined, flag: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const part of list(value)) {
    const eq = part.indexOf('=');
    const [k, v] = eq >= 0 ? [part.slice(0, eq).trim(), part.slice(eq + 1).trim()] : ['*', part];
    if (!k || !v) throw new UsageError(`${flag}: invalid value "${part}"`);
    if (k !== '*' && !isAdapterId(k)) throw new UsageError(`${flag}: unknown assistant "${k}"`);
    out.set(k, v);
  }
  return out;
}

function parseScope(value: string, flag = '--scope'): Scope {
  if (value !== 'project' && value !== 'user') throw new UsageError(`${flag}: expected "project" or "user", got "${value}"`);
  return value;
}

function cancelled<T>(value: T | symbol): value is symbol {
  if (p.isCancel(value)) {
    p.cancel('Cancelled.');
    process.exit(130);
  }
  return false;
}

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;
const color = (c: Parameters<typeof styleText>[0], s: string) => (useColor ? styleText(c, s, { validateStream: false }) : s);

function printSkills(skills: Skill[]): void {
  let category = '';
  for (const s of skills) {
    if (s.category !== category) {
      category = s.category;
      console.log(`\n${color('bold', category)}`);
    }
    console.log(`  ${color('cyan', s.id)}\n    ${s.description}`);
  }
  console.log('');
}

const describeEntry = (e: LockEntry) =>
  `${e.skillId} → ${getAdapter(e.assistant).label} [${e.scope}, ${e.mode}]: ${e.installedPath.join(', ')}`;

function resolveSkills(requested: string[], manifest: Skill[]): Skill[] {
  if (requested.includes('all')) return manifest;
  return requested.map((id) => {
    const skill = manifest.find((s) => s.id === id);
    if (!skill) throw new UsageError(`unknown skill "${id}"; run \`${BIN} list\``);
    return skill;
  });
}

interface Options {
  assistant?: string;
  scope?: string;
  mode?: string;
  skills?: string;
  'generic-dir'?: string;
  dir?: string;
  all?: boolean;
  force?: boolean;
  yes?: boolean;
}

async function cmdAdd(ctx: Context, opts: Options, interactive: boolean): Promise<void> {
  const manifest = loadManifest();
  if (interactive) p.intro(color('inverse', ` ${BIN} `));

  let assistants = list(opts.assistant);
  for (const a of assistants) cliGetAdapter(a);
  if (assistants.length === 0) {
    if (!interactive) throw new UsageError('--assistant is required (or run in a terminal without --yes)');
    const picked = await p.multiselect({
      message: 'Install for which assistants?',
      options: ADAPTERS.map((a) => ({ value: a.id, label: a.label })),
      required: true,
    });
    if (cancelled(picked)) return;
    assistants = picked;
  }

  const scopes = perAssistant(opts.scope, '--scope');
  for (const v of scopes.values()) parseScope(v);
  const modes = perAssistant(opts.mode, '--mode');
  for (const [k, v] of modes) {
    if (k !== '*') cliGetMode(cliGetAdapter(k), v);
  }
  const selections: Selection[] = [];
  for (const id of assistants as AdapterId[]) {
    const adapter = cliGetAdapter(id);
    let modeId = modes.get(id) ?? modes.get('*');
    if (!modeId && adapter.modes.length > 1 && interactive) {
      const picked = await p.select({
        message: `${adapter.label}: install as`,
        options: adapter.modes.map((m, i) => ({ value: m.id, label: m.label, hint: i === 0 ? 'recommended' : undefined })),
      });
      if (cancelled(picked)) return;
      modeId = picked;
    }
    const mode = cliGetMode(adapter, modeId);

    const scopeFlag = scopes.get(id) ?? scopes.get('*');
    let scope: Scope;
    if (scopeFlag) {
      scope = parseScope(scopeFlag);
    } else if (mode.scopes.user && interactive) {
      const picked = await p.select({
        message: `${adapter.label}: install where?`,
        options: [
          { value: 'project' as const, label: 'This project', hint: mode.scopes.project },
          { value: 'user' as const, label: 'User (all projects)', hint: mode.scopes.user },
        ],
      });
      if (cancelled(picked)) return;
      scope = picked;
    } else {
      scope = 'project';
    }
    if (!mode.scopes[scope]) {
      throw new UsageError(`${adapter.label} (${mode.id} mode) supports only: ${Object.keys(mode.scopes).join(', ')} scope`);
    }

    let genericDir: string | undefined;
    if (id === 'generic') {
      genericDir = opts['generic-dir'];
      if (genericDir === undefined && interactive) {
        const picked = await p.text({
          message: 'Generic: directory to write skills into (relative to the project)',
          placeholder: DEFAULT_GENERIC_DIR,
          defaultValue: DEFAULT_GENERIC_DIR,
        });
        if (cancelled(picked)) return;
        genericDir = picked;
      }
      try {
        genericDir = validateGenericDir(genericDir ?? DEFAULT_GENERIC_DIR, ctx.projectDir);
      } catch (err) {
        throw new UsageError((err as Error).message);
      }
    }
    selections.push({ assistant: id, scope, mode: mode.id, genericDir });
  }

  let skills: Skill[];
  if (opts.skills) {
    skills = resolveSkills(list(opts.skills), manifest);
  } else {
    if (!interactive) throw new UsageError('--skills is required (or run in a terminal without --yes)');
    const grouped: Record<string, { value: string; label: string; hint: string }[]> = {};
    for (const s of manifest) {
      (grouped[s.category] ??= []).push({ value: s.id, label: s.id, hint: s.description.slice(0, 70) + '…' });
    }
    const picked = await p.groupMultiselect({ message: 'Which skills?', options: grouped, required: true });
    if (cancelled(picked)) return;
    skills = resolveSkills(picked, manifest);
  }

  const { installed: done, skipped } = await install(ctx, skills, selections, { force: opts.force });
  const log = interactive ? p.log : { success: console.log, warn: console.warn, error: console.error };
  for (const o of done) {
    log.success(`${color('green', '✓')} ${describeEntry(o.entry)}`);
    for (const w of o.warnings) log.warn(`  ${color('yellow', '!')} ${w}`);
  }
  for (const s of skipped) log.error(`${color('red', '✗')} ${s.skillId} → ${s.assistant}: ${s.reason}`);
  if (interactive) p.outro(`${done.length} installed${skipped.length ? `, ${skipped.length} skipped` : ''}. Run \`${BIN} update\` after upgrading.`);
  if (skipped.length) process.exitCode = 1;
}

function filterFrom(opts: Options): { filter: Filter; allSkills: boolean } {
  const assistants = list(opts.assistant);
  for (const a of assistants) cliGetAdapter(a);
  const rawSkills = list(opts.skills);
  const scopes = opts.scope
    ? list(opts.scope).map((s) => {
        if (s.includes('=')) throw new UsageError('--scope: per-assistant scope is only supported with `add`');
        return parseScope(s);
      })
    : undefined;
  return {
    allSkills: rawSkills.includes('all'),
    filter: {
      skills: rawSkills.includes('all') ? undefined : rawSkills,
      assistants: assistants as AdapterId[],
      scopes,
    },
  };
}

async function cmdUpdate(ctx: Context, opts: Options): Promise<void> {
  const report = await update(ctx, loadManifest(), filterFrom(opts).filter);
  for (const o of report.updated) {
    console.log(`${color('green', '↻')} ${describeEntry(o.entry)}`);
    for (const w of o.warnings) console.warn(`  ${color('yellow', '!')} ${w}`);
  }
  for (const e of report.missing) {
    console.warn(`${color('yellow', '!')} ${e.skillId} is no longer in this package; run \`${BIN} remove --skills ${e.skillId}\``);
  }
  const total = report.updated.length + report.unchanged.length;
  if (total + report.missing.length === 0) console.log('Nothing installed here yet. Run `add` first.');
  else console.log(`${report.updated.length} updated, ${report.unchanged.length} already current.`);
}

async function cmdRemove(ctx: Context, opts: Options, interactive: boolean): Promise<void> {
  const parsed = filterFrom(opts);
  let filter = parsed.filter;
  const hasFilter = Boolean(parsed.allSkills || filter.skills?.length || filter.assistants?.length || filter.scopes?.length);
  if (!hasFilter && !opts.all) {
    const entries = await installed(ctx);
    if (entries.length === 0) {
      console.log('Nothing installed here.');
      return;
    }
    if (!interactive) throw new UsageError('pass --skills, --assistant, --scope, or --all to choose what to remove');
    const picked = await p.multiselect({
      message: 'Remove which installs?',
      options: entries.map((e, i) => ({ value: i, label: `${e.skillId} → ${e.assistant}`, hint: `${e.scope}, ${e.mode}` })),
      required: true,
    });
    if (cancelled(picked)) return;
    const removed: LockEntry[] = [];
    for (const i of picked) {
      const e = entries[i];
      removed.push(...(await remove(ctx, { skills: [e.skillId], assistants: [e.assistant], scopes: [e.scope] })));
    }
    for (const e of removed) console.log(`${color('red', '−')} ${describeEntry(e)}`);
    return;
  }
  if (opts.all) filter = {};
  const removed = await remove(ctx, filter);
  for (const e of removed) console.log(`${color('red', '−')} ${describeEntry(e)}`);
  console.log(removed.length ? `${removed.length} removed.` : 'Nothing matched.');
}

export async function main(argv: string[] = process.argv.slice(2)): Promise<void> {
  const { values: opts, positionals } = parseArgs({
    args: argv,
    allowPositionals: true,
    options: {
      assistant: { type: 'string', short: 'a' },
      scope: { type: 'string', short: 's' },
      mode: { type: 'string', short: 'm' },
      skills: { type: 'string' },
      'generic-dir': { type: 'string' },
      dir: { type: 'string', short: 'C' },
      all: { type: 'boolean' },
      force: { type: 'boolean', short: 'f' },
      yes: { type: 'boolean', short: 'y' },
      help: { type: 'boolean', short: 'h' },
      version: { type: 'boolean', short: 'v' },
    },
  });
  if (opts.help) return void console.log(HELP);
  if (opts.version) {
    const pkg = JSON.parse(readFileSync(join(PACKAGE_ROOT, 'package.json'), 'utf8')) as { version: string };
    return void console.log(pkg.version);
  }

  const ctx: Context = { projectDir: resolve(opts.dir ?? process.cwd()), homeDir: homedir(), env: process.env };
  const interactive = !opts.yes && Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const [command = 'add', ...rest] = positionals;
  if (rest.length) throw new UsageError(`unexpected argument "${rest[0]}"`);

  switch (command) {
    case 'add':
    case 'init':
      return cmdAdd(ctx, opts, interactive);
    case 'update':
      return cmdUpdate(ctx, opts);
    case 'remove':
    case 'uninstall':
      return cmdRemove(ctx, opts, interactive);
    case 'list':
      return printSkills(loadManifest());
    default:
      throw new UsageError(`unknown command "${command}"`);
  }
}

export async function run(): Promise<void> {
  try {
    await main();
  } catch (err) {
    const usage = err instanceof UsageError || (err as { code?: string }).code?.startsWith('ERR_PARSE_ARGS');
    console.error(`${color('red', 'error:')} ${(err as Error).message}`);
    if (usage) console.error(`Run \`${BIN} --help\` for usage.`);
    process.exitCode = usage ? 2 : 1;
  }
}
