import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test, vi } from 'vitest';
import { parse } from 'yaml';
import { action } from '../src/action.ts';

const inputs = (fixture: string) => ({ GITHUB_REPOSITORY: 'me/app', GITHUB_RUN_ID: '200', TEST_JOB: 'test', REPORT: `tests/fixtures/${fixture}/junit.xml` });
const offline = () => Promise.reject(new Error('100%\n::error::offline'));

test('unknown is a warning, does not fail, and saves the count', async () => {
  const { log, summary, saved, code } = await action(inputs('healthy-jest'), offline);
  expect(code).toBe(0);
  expect(saved).toEqual({ name: 'ci-trust-9f86d081-19', count: 19 });
  expect(log).toMatch(/^unknown\nnot proven: job list: Error: 100% ::error::offline\n(not proven: .+\n)+::warning title=ci-trust::unknown%0Anot proven: job list: Error: 100%25 ::error::offline%0A.+$/);
  expect(summary).toMatch(/^### ci-trust: unknown\n\nSomething is missing .+\n\n```\nunknown\n(not proven: .+\n)+```\n$/);
});

test('suspicious fails and saves no count', async () => {
  const { log, summary, saved, code } = await action(inputs('r2-hidden-failure'), () => Promise.resolve('{"total_count":1,"jobs":[{"name":"test","conclusion":"success"}]}'));
  expect(log).toMatch(/\n::error title=ci-trust::suspicious%0AR2: /);
  expect(summary).toContain('not evidence that the tests passed');
  expect(saved).toBeUndefined();
  expect(code).toBe(1);
});

test('no count is saved without a report', async () => {
  const outcome = await action(inputs('r6-no-report'), offline);
  expect(outcome.code).toBe(0);
  expect(outcome).not.toHaveProperty('saved');
});

test('each line of "require" is one job', async () => {
  const jobs = () => Promise.resolve('{"total_count":0,"jobs":[]}');
  const { log } = await action({ ...inputs('healthy-jest'), REQUIRE: ' lint, all \n\nbuild\n' }, jobs);
  expect(log.match(/(?<=^not proven: required job ).+(?= is not)/gm)).toEqual(['"test"', '"lint, all"', '"build"']);
});

test('the test command reaches the rules', async () => {
  const get = (path: string) => Promise.resolve(path.includes('/contents/') ? 'jobs: { test: { steps: [{ run: make ci || true }] } }' : '{}');
  const log = async (TEST_COMMAND: string) => (await action({ ...inputs('healthy-jest'), TEST_COMMAND }, get)).log;
  expect(await log('')).not.toContain('R2: ');
  expect(await log('make ci')).toContain('R2: test step "make ci || true" can hide failures with "|| true"');
});

test('the baseline is part of the name of the saved count', async () => {
  const name = async (BASELINE: string) => (await action({ ...inputs('healthy-jest'), BASELINE }, offline)).saved?.name;
  expect(await name('')).toBe('ci-trust-9f86d081-19');
  expect(await name('v2')).toBe('ci-trust-6ad505f2-19');
});

test('action.yml passes every input on, under a name the code reads', () => {
  const { inputs: declared, runs } = parse(readFileSync('action.yml', 'utf8')) as { inputs: object; runs: { steps: [{ env: Record<string, string> }] } };
  const env = Object.entries(runs.steps[0].env);
  const code = readFileSync('src/action.ts', 'utf8') + readFileSync('src/action-main.ts', 'utf8');
  for (const input of Object.keys(declared)) {
    const names = env.filter(([, value]) => value === `\${{ inputs.${input} }}`).map(([name]) => name);
    expect(names, input).toEqual([input === 'token' ? 'GITHUB_TOKEN' : input.replace('-', '_').toUpperCase()]);
    expect(code).toContain(String(names[0]));
  }
});

test.each(['REPORT', 'TEST_JOB'])('fails when the input %s is empty', async (name) => {
  const get = vi.fn(offline);
  const { log, summary, code } = await action({ ...inputs('healthy-jest'), [name]: '' }, get);
  expect(log).toBe('::error title=ci-trust::the inputs "report" and "test-job" are required');
  expect(summary).toContain('are required');
  expect(code).toBe(1);
  expect(get).not.toHaveBeenCalled();
});

test.each([
  ['healthy-jest', 0, 'count-name=ci-trust-9f86d081-19\n'],
  ['r5-nothing-ran', 1, undefined],
])('the bundled Action writes the files GitHub reads: %s', (fixture, code, output) => {
  const folder = mkdtempSync(join(tmpdir(), 'ci-trust-'));
  const files = { GITHUB_STEP_SUMMARY: join(folder, 'summary'), GITHUB_OUTPUT: join(folder, 'output'), COUNT_FILE: join(folder, 'count') };
  const noNetwork = 'data:text/javascript,globalThis.fetch=(url,{headers})=>Promise.reject(headers.Authorization)';
  const { status, stdout } = spawnSync(process.execPath, ['--import', noNetwork, 'dist/action.js'], { encoding: 'utf8', env: { ...inputs(fixture), ...files, GITHUB_TOKEN: 'mine' } });
  const read = (file: string) => { try { return readFileSync(file, 'utf8'); } catch { return undefined; } };
  const written = { summary: read(files.GITHUB_STEP_SUMMARY), output: read(files.GITHUB_OUTPUT), count: read(files.COUNT_FILE) };
  rmSync(folder, { recursive: true });
  expect(status).toBe(code);
  expect(stdout).toContain('job list: Bearer mine\n');
  expect(written).toEqual({ summary: expect.stringMatching(/^### ci-trust: /) as string, output, count: output && '19\n' });
});
