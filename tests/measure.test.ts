import { expect, test, vi } from 'vitest';
import { measure } from '../measure/measure.ts';
import { TARGETS, type Target } from '../measure/targets.ts';

const target: Target = { repo: 'me/app', workflow: 'ci.yml', job: 'test', half: 'tune' };
const LIST = '/repos/me/app/actions/workflows/ci.yml/runs?status=success&per_page=50';
const jobsPath = (id: number) => `/repos/me/app/actions/runs/${String(id)}/attempts/1/jobs?per_page=100&page=1`;
const historyPath = (id: number) => `/repos/me/app/actions/workflows/7/runs?branch=main&status=success&per_page=100&created=%3Ct${String(id)}`;
const filePath = (id: number) => `/repos/me/app/contents/.github/workflows/ci.yml?ref=sha${String(id)}`;
const repository = { id: 1 };
const run = (id: number) => ({
  ...{ id, run_attempt: 1, workflow_id: 7, path: '.github/workflows/ci.yml', head_sha: `sha${String(id)}`, created_at: `t${String(id)}` },
  ...{ html_url: `https://github.com/run/${String(id)}`, event: 'push', repository, head_repository: repository },
});
const newest = Array.from({ length: 50 }, (_, index) => run(100 - index));
const job = (name: string, conclusion: string, seconds: number) => ({
  ...{ name, conclusion, started_at: '2026-12-10T10:00:00Z' },
  completed_at: new Date(Date.UTC(2026, 11, 10, 10, 0, seconds)).toISOString(),
});
const jobs = (...list: ReturnType<typeof job>[]) => JSON.stringify({ total_count: list.length, jobs: list });

function github(changes: Record<string, string> = {}) {
  const earlier = [1, 2, 3, 4, 5].map(run);
  const history = (runs: unknown[]) => JSON.stringify({ total_count: runs.length, workflow_runs: runs });
  const bodies: Record<string, string> = {
    [LIST]: JSON.stringify({ workflow_runs: newest }),
    '/repos/me/app': '{"default_branch":"main"}',
    ...Object.fromEntries([...newest, ...earlier].flatMap(({ id }) => [
      [`/repos/me/app/actions/runs/${String(id)}`, JSON.stringify(run(id))],
      [historyPath(id), history(id === 95 ? earlier.slice(1) : earlier)],
      // The earlier runs took 20, 60, 30, 50 and 40 s.
      [jobsPath(id), jobs(job('test', 'success', [0, 20, 60, 30, 50, 40][id] ?? 60))],
      [filePath(id), 'jobs: { test: { steps: [{ run: npm test }] } }'],
    ])),
    ...changes,
  };
  return vi.fn((path: string) => {
    const body = bodies[path] ?? `GitHub answered 404 for ${path}`;
    return body.startsWith('GitHub answered') ? Promise.reject(new Error(body)) : Promise.resolve(body);
  });
}

test('one row per run, with what the rules found and what they compared', async () => {
  const rows = await measure(target, github({
    [jobsPath(99)]: jobs(job('test', 'skipped', 0)),
    [jobsPath(98)]: jobs(job('test (${{ matrix.node }})', 'skipped', 0), job('lint', 'success', 9)),
    [filePath(97)]: 'jobs: { test: { steps: [{ name: Test, run: npm test || true }] } }',
    [filePath(96)]: 'GitHub answered 404 for it',
    [filePath(94)]: 'jobs: { test: { steps: [{ run: npm test, if: always() }] } }',
    [filePath(93)]: 'jobs: { test: { steps: [{ run: ./ci.sh }] } }',
    [jobsPath(92)]: jobs(job('test', 'success', 60), job('test', 'success', 60)),
  }));
  const link = (id: number) => `https://github.com/run/${String(id)}/attempts/1`;
  const noStep = 'no step without an "if:" runs a known test command, so a failure could go unseen';
  const usual = { event: 'push', jobs: 1, skipped: [], history: 5, usual: 40, findings: [], recognized: true, unproven: [] };
  const passed = { ...usual, conclusion: 'success', seconds: 60 };
  expect(rows).toHaveLength(50);
  expect(rows.slice(0, 9)).toEqual([
    { ...passed, url: link(100) },
    {
      ...{ ...usual, url: link(99), conclusion: 'skipped', seconds: 0, skipped: ['test'] },
      findings: [{ rule: 'R1', evidence: expect.any(String) as string }, { rule: 'R4', evidence: expect.any(String) as string }],
    },
    { ...usual, url: link(98), jobs: 0, recognized: true, skipped: ['test (${{ matrix.node }})'] },
    {
      ...{ ...passed, url: link(97), findings: [{ rule: 'R2', evidence: expect.any(String) as string }] },
      unproven: ['test step "Test" could pass although its test command failed'],
    },
    { ...passed, url: link(96), recognized: false, unproven: ['Error: GitHub answered 404 for it'] },
    { ...passed, url: link(95), history: 4, usual: undefined },
    { ...passed, url: link(94), unproven: [noStep] },
    { ...passed, url: link(93), recognized: false, unproven: [noStep] },
    { ...usual, url: link(92), jobs: 2 },
  ]);
});

test.each([
  ['works on the fourth try', 3, 4, 50],
  ['keeps failing', 9, 4, 'run/80 was not read in full: Error: GitHub answered 502'],
])('a request that GitHub answers with a server error %s', async (_, failures, tries, result) => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
  const start = Date.now();
  const answer = github();
  let failed = 0;
  const get = vi.fn((path: string) => (path === jobsPath(80) && failed++ < failures ? Promise.reject(new Error('GitHub answered 502')) : answer(path)));
  const rows = measure(target, get).then(({ length }) => length, String);
  await vi.runAllTimersAsync();
  expect(Date.now() - start).toBe(21_000);
  vi.useRealTimers();
  expect(await rows).toEqual(typeof result === 'number' ? result : expect.stringContaining(result));
  expect(get.mock.calls.filter(([path]) => path === jobsPath(80))).toHaveLength(tries);
});

test('a list of jobs may take two pages', async () => {
  const page = (...list: ReturnType<typeof job>[]) => JSON.stringify({ total_count: 2, jobs: list });
  const [row] = await measure(target, github({
    [jobsPath(100)]: page(job('lint', 'success', 9)),
    [jobsPath(100).replace(/1$/, '2')]: page(job('test', 'success', 60)),
  }));
  expect(row).toMatchObject({ jobs: 1, seconds: 60 });
});

test('a history of more than one page is complete, because only the newest runs are used', async () => {
  const page = Array.from({ length: 100 }, (_, index) => run(1 + (index % 5)));
  const [row] = await measure(target, github({ [historyPath(100)]: JSON.stringify({ total_count: 500, workflow_runs: page }) }));
  expect(row).toMatchObject({ history: 10, usual: 40 });
});

test('asks for each path once and never for uploads', async () => {
  const get = github();
  await measure(target, get);
  const paths = get.mock.calls.map(([path]) => path);
  expect(new Set(paths).size).toBe(paths.length);
  expect(paths.filter((path) => path.includes('artifacts'))).toEqual([]);
});

test.each([
  ['a short list of runs', LIST, JSON.stringify({ workflow_runs: newest.slice(1) }), 'me/app: GitHub did not list 50 green runs'],
  ['a list that is an error', LIST, '{}', 'me/app: GitHub did not list 50 green runs'],
  ['the rate limit', jobsPath(80), 'GitHub answered 403 for jobs', 'run/80 was not read in full: Error: GitHub answered 403 for jobs'],
  ['a missing run', jobsPath(80), 'GitHub answered 404 for jobs', 'Error: GitHub answered 404 for jobs'],
  ['a list of jobs that is an error', jobsPath(80), '{}', 'run/80 was not read in full: Error: incomplete answer for'],
  ['a job without a name', jobsPath(80), '{"total_count":1,"jobs":[{}]}', 'run/80 was not read in full: not a list of jobs or runs'],
  ['missing jobs of an earlier run', jobsPath(3), '{"total_count":40,"jobs":[]}', 'incomplete answer for'],
  ['missing earlier runs', historyPath(80), '{"total_count":500,"workflow_runs":[]}', 'run/80 was not read in full: Error: incomplete answer for'],
  ['one missing earlier run', historyPath(80), '{"total_count":2,"workflow_runs":[{}]}', 'run/80 was not read in full: Error: incomplete answer for'],
  ['a repo without a default branch', '/repos/me/app', '{}', 'run/100 was not read in full: not a list of jobs or runs'],
  ['the rate limit on a workflow file', filePath(80), 'GitHub answered 403 for a file', 'Error: GitHub answered 403 for a file'],
])('stops at %s instead of recording a gap', async (_, path, body, message) => {
  await expect(measure(target, github({ [path]: body }))).rejects.toThrow(message);
});

test('the two halves are 10 different repos each', () => {
  expect(new Set(TARGETS.map(({ repo }) => repo)).size).toBe(20);
  expect(TARGETS.filter(({ half }) => half === 'tune')).toHaveLength(10);
});
