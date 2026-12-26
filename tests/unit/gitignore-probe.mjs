// Asks git which paths a .gitignore text does not cover, in an own practice repository in the temp folder (never inside the clone).
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { tempDir } from '../../tools/temp-run.mjs';

/** Longest run of one git call */
const GIT_LIMIT_MS = 300000;

/**
 * Which of the paths does git not ignore? null if git is not usable.
 * @param {string} gitignoreText content of the .gitignore (for counter-checks)
 * @param {string[]} paths paths to ask about
 * @returns {string[]|null}
 */
export function notIgnored(gitignoreText, paths) {
  const tmp = tempDir('gitignore-probe-');
  /** Call git in the practice folder. @param {...string} a arguments @returns {import('node:child_process').SpawnSyncReturns<string>} */
  const git = (...a) => spawnSync('git', ['-c', 'safe.directory=*', ...a], { timeout: GIT_LIMIT_MS, cwd: tmp, encoding: 'utf8' });
  if (git('init', '-q').status !== 0) return null;
  fs.writeFileSync(path.join(tmp, '.gitignore'), gitignoreText);
  return paths.filter((p) => git('check-ignore', '-q', '--no-index', p).status === 1);
}
