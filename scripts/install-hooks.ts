/** `npm install` (prepare) hook: point git at scripts/hooks when run inside this repo's own checkout. */
import { execFileSync } from 'node:child_process';
import { chmodSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
try {
  const top = execFileSync('git', ['rev-parse', '--show-toplevel'], { cwd: root, encoding: 'utf8' }).trim();
  if (realpathSync.native(top) === realpathSync.native(root)) {
    try {
      chmodSync(join(root, 'scripts', 'hooks', 'pre-commit'), 0o755);
    } catch {
      // Best-effort on filesystems without POSIX permissions.
    }
    execFileSync('git', ['config', 'core.hooksPath', 'scripts/hooks'], { cwd: root });
    console.log('git hooks: core.hooksPath -> scripts/hooks');
  }
} catch {
  // Not a git checkout (e.g. installed from a tarball): nothing to do.
}
