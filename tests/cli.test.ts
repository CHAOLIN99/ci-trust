import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { main } from '../src/cli.ts';
import type { Get } from '../src/github/run.ts';

const RUN = '/repos/me/app/actions/runs/200';
const EARLIER = '/repos/me/app/actions/workflows/7/runs?status=success&per_page=10&created=%3C2026-12-10T10%3A00%3A00Z';
const run = { id: 200, run_attempt: 2, path: '.github/workflows/ci.yml', head_sha: 'abc', workflow_id: 7, created_at: '2026-12-10T10:00:00Z' };
const HISTORY = 'not proven: number of tests: not compared with earlier runs';
const NO_TIME = 'not proven: job time: the run does not have exactly one finished test job';
const folder = (fixture: string) => `tests/fixtures/${fixture}`;
const file = (fixture: string, name: string) => readFileSync(`${folder(fixture)}/${name}`, 'utf8');

const history = JSON.parse(readFileSync('tests/fixtures/history.json', 'utf8')) as { jobs: { run_id: number; [name: string]: unknown }[] }[];
const earlier = (runs: typeof history) => ({
  [EARLIER]: JSON.stringify({ workflow_runs: runs.map(({ jobs: [job] }) => ({ id: job?.run_id, run_attempt: 1 })) }),
  ...Object.fromEntries(runs.map(({ jobs }) => [
    `/repos/me/app/actions/runs/${String(jobs[0]?.run_id)}/attempts/1/jobs?per_page=100&page=1`,
    JSON.stringify({ total_count: jobs.length, jobs }),
  ])),
});

function github(fixture: string, changes: Record<string, string> = {}): Get {
  const bodies: Record<string, string> = {
    [RUN]: JSON.stringify(run),
    [`${RUN}/attempts/2/jobs?per_page=100&page=1`]: file(fixture, 'jobs.json'),
    '/repos/me/app/contents/.github/workflows/ci.yml?ref=abc': file(fixture, 'workflow.yml'),
    ...earlier(history),
    ...changes,
  };
  return (path) => {
    const body = bodies[path];
    return body === undefined ? Promise.reject(new Error(`404 ${path}`)) : Promise.resolve(body);
  };
}

const args = (fixture: string, ...more: string[]) => [
  ...['check', '--repo', 'me/app', '--run', '200', '--test-job', 'test'],
  ...['--report', `${folder(fixture)}/junit.xml`, ...more],
];
const TIMES = { started_at: '2026-12-10T10:00:05Z', completed_at: '2026-12-10T10:01:05Z' };
type Job = [name: string, conclusion: string | null];
const page = (number: number, total: number, ...list: Job[]) => ({
  [`${RUN}/attempts/2/jobs?per_page=100&page=${String(number)}`]: JSON.stringify({ total_count: total, jobs: list.map(([name, conclusion]) => ({ name, conclusion, ...(conclusion && TIMES) })) }),
});
const jobs = (...list: Job[]) => page(1, list.length, ...list);

test.each(['healthy-pytest', 'healthy-vitest', 'healthy-jest', 'r3-fewer-tests'])('%s: only the number of tests is not proven', async (fixture) => {
  expect(await main(args(fixture), github(fixture))).toEqual({ output: `unknown\n${HISTORY}`, code: 2 });
});

test.each([
  ['r1-skipped-job', ['R1', 'R4']],
  ['r2-hidden-failure', ['R2']],
  ['r4-too-fast', ['R4']],
  ['r5-nothing-ran', ['R5']],
  ['r6-no-report', ['R6']],
])('%s is suspicious', async (fixture, rules) => {
  const { output, code } = await main(args(fixture, '--json'), github(fixture));
  const result = JSON.parse(output) as { verdict: string; findings: { rule: string }[] };
  expect(result).toMatchObject({ verdict: 'suspicious', findings: rules.map((rule) => ({ rule })) });
  expect(code).toBe(1);
});

test('text output lists the findings and what was not proven', async () => {
  expect((await main(args('r1-skipped-job'), github('r1-skipped-job'))).output).toBe(
    ['suspicious', 'R1: skipped, which GitHub reports as success: "test"', 'R4: the test job took 0 s, under 25% of 61 s, the median of 5 earlier runs', 'not proven: report: missing', HISTORY].join('\n'),
  );
});

test.each([
  ['the test job is not in the run', jobs(['build', 'success']), `required job "test" is not in the run\n${NO_TIME}`],
  ['a job has not finished', jobs(['test', null]), `required job "test" has not finished\n${NO_TIME}`],
  ['one of two jobs with the name failed', jobs(['test', 'success'], ['test', 'failure']), `required job "test" concluded failure\n${NO_TIME}`],
  ['two jobs have the name', jobs(['test', 'success'], ['test', 'success']), NO_TIME.replace('not proven: ', '')],
  ['only 4 earlier runs exist', earlier(history.slice(1)), 'job time: not enough history, 4 of 5 earlier runs'],
  ['an earlier run skipped the job', earlier(history.with(0, { jobs: [{ run_id: 9, name: 'test', conclusion: 'skipped', ...TIMES }] })), 'job time: not enough history, 4 of 5 earlier runs'],
  ['an earlier run has no such job', earlier(history.with(0, { jobs: [{ run_id: 9, name: 'build', conclusion: 'success', ...TIMES }] })), 'job time: not enough history, 4 of 5 earlier runs'],
  ['an earlier run has no job times', earlier(history.with(0, { jobs: [{ run_id: 9, name: 'test', conclusion: 'success' }] })), 'job time: not enough history, 4 of 5 earlier runs'],
  ['the list of earlier runs is an error', { [EARLIER]: '{"message":"no"}' }, 'earlier runs: not a list of runs'],
  ['an earlier run cannot be loaded', { [EARLIER]: '{"workflow_runs":[{"id":9,"run_attempt":3}]}' }, 'earlier runs: Error: 404 /repos/me/app/actions/runs/9/attempts/3/jobs?per_page=100&page=1'],
  ['the workflow file has no such job', { '/repos/me/app/contents/.github/workflows/ci.yml?ref=abc': 'jobs: {}' }, 'workflow file: not exactly one job "test" with steps in the workflow'],
  ['the job list is an error', { [`${RUN}/attempts/2/jobs?per_page=100&page=1`]: '{"message":"no"}' }, `job list: not a list of jobs\n${NO_TIME}`],
  ['a page is missing', { ...page(1, 2, ['test', 'success']), ...page(2, 2) }, `job list: the response has 1 of 2 jobs\n${NO_TIME}`],
])('unknown when %s', async (_, changes, reason) => {
  const output = `unknown\nnot proven: ${reason}\n${HISTORY}`;
  expect(await main(args('healthy-jest'), github('healthy-jest', changes))).toEqual({ output, code: 2 });
});

test.each([
  ['one of two test jobs failed', jobs(['test', 'success'], ['test', 'failure'])],
  ['the test job is absent', jobs(['build', 'success'])],
  ['the run cannot be read', { [RUN]: '' }],
])('a missing report is not called a passed job when %s', async (_, changes) => {
  expect((await main(args('r6-no-report'), github('r6-no-report', changes))).output).toMatch(/^unknown\n/);
});

test('a repository name may start with a dot', async () => {
  expect((await main(args('healthy-jest').with(2, 'me/.github'), github('healthy-jest'))).output).toContain('404 /repos/me/.github/actions/runs/200');
});

test('a skipped job is found although the workflow file is gone', async () => {
  const get = github('r1-skipped-job', { [RUN]: JSON.stringify({ ...run, path: 'a?b#c/d.yml' }) });
  const { output, code } = await main(args('r1-skipped-job'), get);
  expect(output).toMatch(/^suspicious\nR1: .+\nR4: .+\nnot proven: workflow file: Error: 404 \/repos\/me\/app\/contents\/a%3Fb%23c\/d.yml\?ref=abc\n/);
  expect(code).toBe(1);
});

test('unknown when GitHub cannot be reached', async () => {
  const output = `unknown\nnot proven: job list: Error: offline\nnot proven: workflow file: Error: offline\n${NO_TIME}\n${HISTORY}`;
  expect(await main(args('healthy-jest'), () => Promise.reject(new Error('offline')))).toEqual({ output, code: 2 });
});

test('unknown when the report cannot be read and the job did not pass', async () => {
  const broken = args('healthy-jest').with(-1, 'tests/fixtures/README.md');
  const { output, code } = await main(broken, github('healthy-jest', jobs(['test', 'failure'])));
  expect(output).toMatch(/^unknown\nnot proven: required job "test" concluded failure\nnot proven: report: (?!missing).+\nnot proven: number of tests.+$/);
  expect(code).toBe(2);
});

test('--require adds jobs, and a repeated name counts once', async () => {
  const more = ['--require', 'lint', '--require', 'lint', '--require', 'test'];
  expect((await main(args('healthy-jest', ...more), github('healthy-jest'))).output).toBe(
    `unknown\nnot proven: required job "lint" is not in the run\n${HISTORY}`,
  );
});

test('R6 fires when the test job is one of several', async () => {
  const several = jobs(['build', 'failure'], ['test', 'success']);
  expect((await main(args('r6-no-report'), github('r6-no-report', several))).output).toContain('\nR6: ');
});

test('a skipped job on the second page is found', async () => {
  const pages = { ...page(1, 2, ['test', 'success']), ...page(2, 2, ['lint', 'skipped']) };
  expect((await main(args('healthy-jest', '--require', 'lint'), github('healthy-jest', pages))).code).toBe(1);
});

test('text from strangers cannot pass a runner command', async () => {
  const get = github('healthy-jest', jobs(['test', 'x\r\n::error::owned\u2028\u202e##[error]']));
  const { output } = await main(args('healthy-jest'), get);
  expect((await main(args('healthy-jest', '--json'), get)).output).toContain('"required job \\"test\\" concluded x ::error::owned # #[error]"');
  expect(output).toBe('unknown\nnot proven: required job "test" concluded x ::error::owned # #[error]\n' + HISTORY);
});

test.each([
  ['no arguments', []],
  ['another command', args('healthy-jest').with(0, 'chek')],
  ['a repository that is not owner/name', args('healthy-jest').with(2, 'me/app/../..')],
  ['a longer path', args('healthy-jest').with(2, 'x/me/app')],
  ['a repository named ..', args('healthy-jest').with(2, 'me/..')],
  ['an owner named ..', args('healthy-jest').with(2, '../app')],
  ['a run that is not a number', args('healthy-jest').with(4, '200/x')],
  ['a run that only ends in a number', args('healthy-jest').with(4, 'x/200')],
  ['no test job', args('healthy-jest').with(6, '')],
  ['no report', args('healthy-jest').with(8, '')],
  ['an unknown option', args('healthy-jest', '--trust')],
])('%s prints the usage and is never trusted', async (_, bad) => {
  const { output, code } = await main(bad, github('healthy-jest'));
  expect(output).toMatch(/^usage: /);
  expect(code).toBe(2);
});
