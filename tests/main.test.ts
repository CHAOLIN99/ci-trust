import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';

const node = (args: string[], env = {}) => spawnSync(process.execPath, args, { encoding: 'utf8', env });

test('the command prints its result and sets the exit code', () => {
  const { stdout, status } = node(['src/main.ts', 'check']);
  expect(stdout).toMatch(/^usage: ci-trust check .+\n$/);
  expect(status).toBe(2);
});

test.each([
  [{ GH_TOKEN: 'first', GITHUB_TOKEN: 'second' }, 'Bearer first'],
  [{ GH_TOKEN: '', GITHUB_TOKEN: 'second' }, 'Bearer second'],
])('takes the token from %o', (env, header) => {
  const offline = 'data:text/javascript,globalThis.fetch=(url,{headers})=>Promise.reject(headers.Authorization)';
  const options = ['--repo', 'me/app', '--run', '1', '--report', 'none.xml', '--test-job', 'test'];
  expect(node(['--import', offline, 'src/main.ts', 'check', ...options], env).stdout).toContain(`job list: ${header}\n`);
});

test('a crash is unknown, not suspicious', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ci-trust-'));
  copyFileSync('src/main.ts', join(folder, 'main.ts'));
  const { stdout, status } = node([join(folder, 'main.ts')]);
  rmSync(folder, { recursive: true });
  expect(stdout).toMatch(/^unknown\nnot proven: ci-trust itself failed/);
  expect(status).toBe(2);
});
