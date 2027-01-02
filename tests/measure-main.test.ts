import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { measure } from '../measure/measure.ts';
import { measureReports } from '../measure/reports.ts';
import { REPORT_TARGETS, TARGETS } from '../measure/targets.ts';

// So that no test can send a request to a real repo.
vi.mock('../measure/measure.ts', () => ({ measure: vi.fn() }));
vi.mock('../measure/reports.ts', () => ({ measureReports: vi.fn() }));

const argv = process.argv;
let folder: string;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'ci-trust-'));
  vi.spyOn(console, 'log').mockReturnValue();
  vi.spyOn(console, 'error').mockReturnValue();
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  process.argv = argv;
  process.exitCode = undefined;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

async function start(token: string, ...args: string[]) {
  vi.stubEnv('GH_TOKEN', token);
  vi.resetModules();
  process.argv = ['node', 'measure/main.ts', ...args];
  vi.mocked(measure).mockClear();
  await import('../measure/main.ts');
  return vi.mocked(measure).mock.calls.map(([target]) => target.repo);
}

test('a repo that fails does not stop the others, and only it is asked for again', async () => {
  const row = { url: '', event: 'push', jobs: 1, skipped: [], history: 5, findings: [], recognized: true, unproven: [] };
  const [first, second] = TARGETS.filter(({ half }) => half === 'test');
  vi.mocked(measure).mockImplementation(({ repo }) => (repo === first?.repo ? Promise.reject(new Error('limit')) : Promise.resolve([row, { ...row, findings: [{ rule: 'R1', evidence: '' }] }, row])));
  expect(await start('secret', 'test', folder)).toEqual(TARGETS.filter(({ half }) => half === 'test').map(({ repo }) => repo));
  expect(process.exitCode).toBe(1);
  expect(console.error).toHaveBeenCalledExactlyOnceWith('Error: limit');
  expect(console.log).toHaveBeenCalledWith(`${String(second?.repo)}: 3 runs, 1 with a finding`);
  expect(readdirSync(folder)).toHaveLength(9);
  expect(JSON.parse(readFileSync(join(folder, `${String(second?.repo.replace('/', '__'))}.json`), 'utf8'))).toEqual({ ...second, rows: [row, { ...row, findings: [{ rule: 'R1', evidence: '' }] }, row] });

  expect(await start('secret', 'test', folder)).toEqual([first?.repo]);
});

test('a half of the repos with reports runs the rules that need one', async () => {
  vi.mocked(measureReports).mockResolvedValue([]);
  expect(await start('secret', 'reports-tune', folder)).toEqual([]);
  expect(vi.mocked(measureReports).mock.calls.map(([target]) => target)).toEqual(REPORT_TARGETS.filter(({ half }) => half === 'reports-tune'));
  expect(readdirSync(folder)).toHaveLength(6);
});

test.each([
  ['a token', '', ['tune', 'nowhere']],
  ['a half', 'secret', ['all', 'nowhere']],
  ['a folder', 'secret', ['tune']],
])('does not start without %s', async (_, token, args) => {
  await expect(start(token, ...args)).rejects.toThrow('usage: ');
  expect(measure).not.toHaveBeenCalled();
});
