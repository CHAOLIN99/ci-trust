import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { main } from '../src/cli.ts';
import type { Get } from '../src/github/run.ts';

const RUN = '/repos/me/app/actions/runs/200';
const run = { run_attempt: 2, path: '.github/workflows/ci.yml', head_sha: 'abc' };
const HISTORY = 'not proven: history: not compared with earlier runs';
const folder = (fixture: string) => `tests/fixtures/${fixture}`;
const file = (fixture: string, name: string) => readFileSync(`${folder(fixture)}/${name}`, 'utf8');

function github(fixture: string, changes: Record<string, string> = {}): Get {
  const bodies: Record<string, string> = {
    [RUN]: JSON.stringify(run),
    [`${RUN}/attempts/2/jobs?per_page=100&page=1`]: file(fixture, 'jobs.json'),
    '/repos/me/app/contents/.github/workflows/ci.yml?ref=abc': file(fixture, 'workflow.yml'),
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
type Job = [name: string, conclusion: string | null];
const page = (number: number, total: number, ...list: Job[]) => ({
  [`${RUN}/attempts/2/jobs?per_page=100&page=${String(number)}`]: JSON.stringify({ total_count: total, jobs: list.map(([name, conclusion]) => ({ name, conclusion })) }),
});
const jobs = (...list: Job[]) => page(1, list.length, ...list);

test.each(['healthy-pytest', 'healthy-vitest', 'healthy-jest', 'r3-fewer-tests', 'r4-too-fast'])('%s: only the history is not proven', async (fixture) => {
  expect(await main(args(fixture), github(fixture))).toEqual({ output: `unknown\n${HISTORY}`, code: 2 });
});

test.each([
  ['r1-skipped-job', ['R1']],
  ['r2-hidden-failure', ['R2']],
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
    ['suspicious', 'R1: skipped, which GitHub reports as success: "test"', 'not proven: report: missing', HISTORY].join('\n'),
  );
});

test.each([
  ['the test job is not in the run', jobs(['build', 'success']), 'required job "test" is not in the run'],
  ['a job has not finished', jobs(['test', null]), 'required job "test" has not finished'],
  ['one of two jobs with the name failed', jobs(['test', 'success'], ['test', 'failure']), 'required job "test" concluded failure'],
  ['the workflow file has no such job', { '/repos/me/app/contents/.github/workflows/ci.yml?ref=abc': 'jobs: {}' }, 'workflow file: not exactly one job "test" with steps in the workflow'],
  ['the job list is an error', { [`${RUN}/attempts/2/jobs?per_page=100&page=1`]: '{"message":"no"}' }, 'job list: not a list of jobs'],
  ['a page is missing', { ...page(1, 2, ['test', 'success']), ...page(2, 2) }, 'job list: the response has 1 of 2 jobs'],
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
  expect(output).toMatch(/^suspicious\nR1: .+\nnot proven: workflow file: Error: 404 \/repos\/me\/app\/contents\/a%3Fb%23c\/d.yml\?ref=abc\n/);
  expect(code).toBe(1);
});

test('unknown when GitHub cannot be reached', async () => {
  const output = `unknown\nnot proven: job list: Error: offline\nnot proven: workflow file: Error: offline\n${HISTORY}`;
  expect(await main(args('healthy-jest'), () => Promise.reject(new Error('offline')))).toEqual({ output, code: 2 });
});

test('unknown when the report cannot be read and the job did not pass', async () => {
  const broken = args('healthy-jest').with(-1, 'tests/fixtures/README.md');
  const { output, code } = await main(broken, github('healthy-jest', jobs(['test', 'failure'])));
  expect(output).toMatch(/^unknown\nnot proven: required job "test" concluded failure\nnot proven: report: (?!missing).+\nnot proven: history.+$/);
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
