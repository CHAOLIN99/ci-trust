import { expect, test, vi } from 'vitest';
import { measure } from '../measure/measure.ts';
import { measureReports } from '../measure/reports.ts';
import { REPORT_TARGETS, TARGETS, type ReportTarget, type Target } from '../measure/targets.ts';
import type { Report } from '../src/report/junit.ts';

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

const reportTarget: ReportTarget = { repo: 'me/app', workflow: 'ci.yml', job: 'test', half: 'reports-tune', artifact: 'my report', file: 'junit.xml' };
const uploadsPath = (id: number) => `/repos/me/app/actions/runs/${String(id)}/artifacts?per_page=100&name=my%20report`;
const zipPath = (id: number) => `/repos/me/app/actions/artifacts/${String(id)}/zip`;
const uploads = (...artifacts: object[]) => JSON.stringify({ total_count: artifacts.length, artifacts });
const ran = (executed: number, failed = 0): Report => ({ status: 'read', total: 100, executed, failed });

/** The upload of run 7 has the id 7. The earlier runs executed 20, 60, 30, 50 and 40 tests. */
function measured(reports: Record<number, Report> = {}, changes: Record<string, string> = {}) {
  const ids = [...newest.map(({ id }) => id), 1, 2, 3, 4, 5];
  const get = github({ ...Object.fromEntries(ids.map((id) => [uploadsPath(id), uploads({ id })])), ...changes });
  const all: Record<number, Report> = { 1: ran(20), 2: ran(60), 3: ran(30), 4: ran(50), 5: ran(40), ...reports };
  const readZip = vi.fn((path: string) => Promise.resolve(all[Number(/(\d+)\/zip$/.exec(path)?.[1])] ?? ran(40)));
  return { rows: measureReports(reportTarget, get, readZip), readZip };
}

test('one row per run with a report, with its counts and what the rules found', async () => {
  const { rows, readZip } = measured(
    { 99: ran(27), 98: ran(0), 97: ran(40, 2), 95: { status: 'unreadable', reason: 'cut off' }, 90: ran(40, 2) },
    {
      [uploadsPath(96)]: uploads(),
      [uploadsPath(94)]: uploads({ id: 94, expired: true }),
      [uploadsPath(93)]: uploads(),
      [jobsPath(93)]: jobs(job('test', 'skipped', 0)),
      [uploadsPath(92)]: uploads(),
      [jobsPath(92)]: jobs(job('lint', 'success', 9)),
      [uploadsPath(91)]: uploads({ id: 7 }, { id: 91 }, { id: 8 }),
      [jobsPath(90)]: jobs(job('test', 'success', 60), job('test', 'failure', 60)),
      [uploadsPath(89)]: uploads(),
      [jobsPath(89)]: jobs(job('test', 'success', 60), job('test', 'success', 60)),
    },
  );
  const row = (id: number, change: object, ...rules: string[]) => ({
    ...{ url: `https://github.com/run/${String(id)}/attempts/1`, event: 'push', conclusion: 'success', history: 5, usual: 40 },
    ...change,
    findings: rules.map((rule) => ({ rule, evidence: expect.any(String) as string })),
  });
  const read = { report: 'read', total: 100, executed: 40, failed: 0 };
  expect((await rows).slice(0, 12)).toEqual([
    row(100, read),
    row(99, { ...read, executed: 27 }, 'R3'),
    row(98, { ...read, executed: 0 }, 'R3', 'R5'),
    row(97, { ...read, failed: 2 }, 'R2'),
    row(96, { report: 'missing' }, 'R6'),
    // The fake GitHub lists only 4 earlier runs for this one.
    row(95, { report: 'unreadable', history: 4, usual: undefined }, 'R6'),
    row(94, { report: 'expired' }),
    row(93, { report: 'missing', conclusion: 'skipped' }),
    row(92, { report: 'missing', conclusion: undefined }),
    row(91, read),
    row(90, { ...read, failed: 2, conclusion: 'failure' }),
    row(89, { report: 'missing' }, 'R6'),
  ]);
  expect(await rows).toHaveLength(50);
  expect(readZip).toHaveBeenCalledWith(zipPath(91), 'junit.xml');
  expect(readZip).not.toHaveBeenCalledWith(zipPath(94), 'junit.xml');
  // 50 runs and 5 earlier ones, without the 5 that have no upload to read.
  expect(readZip).toHaveBeenCalledTimes(50);
});

test.each([
  ['failed tests', { 2: ran(60, 1) }, {}],
  ['no tests', { 2: ran(0) }, {}],
  ['no report', {}, { [uploadsPath(2)]: uploads() }],
  ['an expired report', {}, { [uploadsPath(2)]: uploads({ id: 2, expired: true }) }],
])('an earlier run with %s is not compared with, as in the Action', async (_, reports, changes) => {
  expect((await measured(reports, changes).rows)[0]).toMatchObject({ history: 4, usual: undefined });
});

test.each([
  ['a list of uploads that is an error', { [uploadsPath(80)]: '{}' }, 'run/80 was not read in full: Error: incomplete answer for'],
  ['a list of uploads with a gap', { [uploadsPath(80)]: '{"total_count":1,"artifacts":[]}' }, 'run/80 was not read in full: Error: incomplete answer for'],
  ['missing uploads of an earlier run', { [uploadsPath(3)]: 'GitHub answered 403 for uploads' }, 'run/100 was not read in full: Error: GitHub answered 403'],
  ['a list of jobs that is an error', { [jobsPath(80)]: '{}' }, 'run/80 was not read in full: Error: incomplete answer for'],
  ['a job without a name', { [jobsPath(80)]: '{"total_count":1,"jobs":[{}]}' }, 'run/80 was not read in full: not a list of jobs or runs'],
  ['a repo without a default branch', { '/repos/me/app': '{}' }, 'run/100 was not read in full: not a list of jobs or runs'],
  ['a short list of runs', { [LIST]: '{}' }, 'GitHub did not list 50 green runs'],
])('with reports, stops at %s instead of recording a gap', async (_, changes, message) => {
  await expect(measured({}, changes).rows).rejects.toThrow(message);
});

test('the two halves with reports are 6 different repos each', () => {
  expect(new Set(REPORT_TARGETS.map(({ repo }) => repo)).size).toBe(12);
  expect(REPORT_TARGETS.filter(({ half }) => half === 'reports-tune')).toHaveLength(6);
});
