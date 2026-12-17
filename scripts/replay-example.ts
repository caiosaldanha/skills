/**
 * Regenerate one example by replaying its scripted conversation against the skill file.
 *
 *   node scripts/replay-example.ts examples/<category>/<skill>/<scenario>
 *
 * scenario.yaml:
 *   skill: <category>/<skill>.md     # path from the repo root
 *   summary: one line
 *   model: claude-sonnet-5           # optional; overridden by $REPLAY_MODEL
 *   turns:                           # canned user messages, sent in order
 *     - |
 *       first message
 *     - |
 *       answer to the skill's questions
 *
 * The skill file is the system prompt; every turn is sent with tools disabled via headless Claude Code
 * (`claude -p`, resuming one session), from an empty temp directory so no CLAUDE.md or project settings leak in.
 * Writes output.md (final reply) and transcript.md (whole conversation) next to scenario.yaml.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { load } from 'js-yaml';

interface Scenario {
  skill: string;
  summary: string;
  model?: string;
  turns: string[];
}

const DEFAULT_MODEL = 'claude-sonnet-5';
const repoRoot = resolve(import.meta.dirname, '..');

const scenarioDir = resolve(process.argv[2] ?? '');
if (!process.argv[2]) {
  console.error('usage: node scripts/replay-example.ts examples/<category>/<skill>/<scenario>');
  process.exit(2);
}
const scenario = load(readFileSync(join(scenarioDir, 'scenario.yaml'), 'utf8')) as Scenario;
if (!scenario?.skill || !Array.isArray(scenario.turns) || scenario.turns.length === 0) {
  console.error(`${scenarioDir}/scenario.yaml needs "skill" and a non-empty "turns" list`);
  process.exit(2);
}
const model = process.env.REPLAY_MODEL || scenario.model || DEFAULT_MODEL;
const skillFile = join(repoRoot, scenario.skill);
const sandbox = mkdtempSync(join(tmpdir(), 'skill-replay-'));

function ask(message: string, sessionId?: string): { result: string; session_id: string } {
  const args = [
    '-p', message,
    '--model', model,
    '--system-prompt-file', skillFile,
    '--tools', '',
    '--setting-sources', 'project',
    '--strict-mcp-config',
    '--disable-slash-commands',
    '--output-format', 'json',
    ...(sessionId ? ['--resume', sessionId] : []),
  ];
  const out = execFileSync('claude', args, { cwd: sandbox, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  const parsed = JSON.parse(out) as { result: string; session_id: string; is_error?: boolean };
  if (parsed.is_error) throw new Error(`claude returned an error: ${parsed.result}`);
  return parsed;
}

try {
  const transcript: string[] = [
    `# Transcript: ${scenario.summary}`,
    '',
    `Skill: \`${scenario.skill}\` · Model: \`${model}\` · Regenerate: \`node scripts/replay-example.ts ${process.argv[2].replace(/\\/g, '/')}\``,
  ];
  let sessionId: string | undefined;
  let last = '';
  scenario.turns.forEach((turn, i) => {
    console.error(`turn ${i + 1}/${scenario.turns.length}…`);
    const reply = ask(turn.trim(), sessionId);
    sessionId = reply.session_id;
    last = reply.result.trim();
    transcript.push('', `## User (turn ${i + 1})`, '', turn.trim(), '', `## Assistant (turn ${i + 1})`, '', last);
  });
  writeFileSync(join(scenarioDir, 'output.md'), last + '\n');
  writeFileSync(join(scenarioDir, 'transcript.md'), transcript.join('\n') + '\n');
  console.error(`wrote ${join(scenarioDir, 'output.md')} and transcript.md`);
} finally {
  rmSync(sandbox, { recursive: true, force: true });
}
