import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { action } from '../src/action.ts';
import { main } from '../src/cli.ts';
import type { Get } from '../src/github/run.ts';

const RUN = '/repos/me/app/actions/runs/200';
const JOBS = `${RUN}/attempts/2/jobs?per_page=100&page=`;
const WORKFLOW = '/repos/me/app/contents/.github/workflows/ci.yml?ref=abc';
const EARLIER = '/repos/me/app/actions/workflows/7/runs?branch=release%2F1&status=success&per_page=100&created=%3C2026-12-10T10%3A00%3A00Z';
const run = { id: 200, run_attempt: 2, path: '.github/workflows/ci.yml', head_sha: 'abc', workflow_id: 7, created_at: '2026-12-10T10:00:00Z' };
const TRUSTED = { output: 'trusted', code: 0 };
const NOT_UPLOADED = 'not proven: report: nothing shows that this exact file was uploaded while the test job ran';
const NOT_THEN = 'not proven: report: not every test suite in it has a time at which the test job ran';
const NO_TIME = 'not proven: job time: the run does not have exactly one finished test job';
const FOUR_TIMES = 'job time: not enough history, 4 of 5 earlier runs';
const FOUR_COUNTS = 'number of tests: not enough history, 4 of 5 earlier runs';
const FOUR_RUNS = `${FOUR_TIMES}\nnot proven: ${FOUR_COUNTS}`;
const folder = (fixture: string) => `tests/fixtures/${fixture}`;
const file = (fixture: string, name: string) => readFileSync(`${folder(fixture)}/${name}`, 'utf8');

type Run = { jobs: { run_id: number; [name: string]: unknown }[]; executed: number; from?: number; saved?: string[] };
const history = JSON.parse(readFileSync('tests/fixtures/history.json', 'utf8')) as [Run, ...Run[]];
const earlier = (runs: Run[]) => ({
  [EARLIER]: JSON.stringify({
    workflow_runs: runs.map(({ jobs: [job], from = 1 }) => ({ id: job?.run_id, run_attempt: 1, repository: { id: 1 }, head_repository: { id: from } })),
  }),
  ...Object.fromEntries(runs.flatMap(({ jobs, executed, saved = [`ci-trust-9f86d081-${String(executed)}`] }) => [
    [`/repos/me/app/actions/runs/${String(jobs[0]?.run_id)}/attempts/1/jobs?per_page=100&page=1`, JSON.stringify({ total_count: jobs.length, jobs })],
    ...Object.entries(artifacts(jobs[0]?.run_id ?? 0, saved.length + 1, ['junit.xml', ...saved])),
  ])),
});
const ARTIFACTS = (id: number, number = 1) => `/repos/me/app/actions/runs/${String(id)}/artifacts?per_page=100&page=${String(number)}`;
const artifacts = (id: number, total: number, names: string[], number = 1) => ({
  [ARTIFACTS(id, number)]: JSON.stringify({ total_count: total, artifacts: names.map((name) => ({ name })) }),
});
const earlierWith = (change: Partial<Run>) => earlier(history.with(0, { ...history[0], ...change }));
const earlierJob = (job: Record<string, unknown>) => earlierWith({ jobs: [{ run_id: 9, ...job }] });

const upload = (fixture: string, created_at: string, number = 1, total = 1) => {
  const report = `${folder(fixture)}/junit.xml`;
  const digest = existsSync(report) && `sha256:${createHash('sha256').update(readFileSync(report)).digest('hex')}`;
  return { [ARTIFACTS(200, number)]: JSON.stringify({ total_count: total, artifacts: [{ name: 'report', digest, created_at }] }) };
};

function github(fixture: string, changes: Record<string, string> = {}): Get {
  const bodies: Record<string, string> = {
    '/repos/me/app': '{"default_branch":"release/1"}',
    [RUN]: JSON.stringify(run),
    [`${JOBS}1`]: file(fixture, 'jobs.json'),
    [WORKFLOW]: file(fixture, 'workflow.yml'),
    ...earlier(history),
    ...upload(fixture, '2026-12-10T10:00:10Z'),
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
const inputs = (fixture: string) => ({ GITHUB_REPOSITORY: 'me/app', GITHUB_RUN_ID: '200', TEST_JOB: 'test', REPORT: `${folder(fixture)}/junit.xml` });
const TIMES = { started_at: '2026-12-10T10:00:05Z', completed_at: '2026-12-10T10:01:05Z' };
type Job = [name: string, conclusion: string | null];
const page = (number: number, total: number, ...list: Job[]) => ({
  [JOBS + String(number)]: JSON.stringify({ total_count: total, jobs: list.map(([name, conclusion]) => ({ name, conclusion, ...(conclusion && TIMES) })) }),
});
const jobs = (...list: Job[]) => page(1, list.length, ...list);

test.each(['healthy-pytest', 'healthy-vitest', 'healthy-jest'])('%s is trusted', async (fixture) => {
  expect(await main(args(fixture), github(fixture))).toEqual(TRUSTED);
});

test('the Action reports a trusted run as a notice', async () => {
  expect(await action(inputs('healthy-jest'), github('healthy-jest'))).toEqual({
    log: 'trusted\n::notice title=ci-trust::trusted',
    summary: '### ci-trust: trusted\n\nNo sign that this green result is an accident.\n\n```\ntrusted\n```\n',
    saved: { name: 'ci-trust-9f86d081-19', count: 19 },
    code: 0,
  });
});

test.each([
  ['r1-skipped-job', ['R1', 'R4']],
  ['r2-hidden-failure', ['R2']],
  ['r3-fewer-tests', ['R3']],
  ['r4-too-fast', ['R4']],
  ['r5-nothing-ran', ['R3', 'R5']],
  ['r6-no-report', ['R6']],
])('%s is suspicious', async (fixture, rules) => {
  const { output, code } = await main(args(fixture, '--json'), github(fixture));
  const result = JSON.parse(output) as { verdict: string; findings: { rule: string }[] };
  expect(result).toMatchObject({ verdict: 'suspicious', findings: rules.map((rule) => ({ rule })) });
  expect(code).toBe(1);
});

test('text output lists the findings and what was not proven', async () => {
  expect((await main(args('r1-skipped-job'), github('r1-skipped-job'))).output).toBe(
    ['suspicious', 'R1: skipped, which GitHub reports as success: "test"', 'R4: the test job took 0 s, under 25% of 61 s, the median of 5 earlier runs', 'not proven: report: missing'].join('\n'),
  );
});

test.each([
  ['the test job is not in the run', jobs(['build', 'success']), `required job "test" is not in the run\n${NO_TIME}`],
  [
    'only skipped jobs that can stand for the test job are named, once each',
    jobs(['${{ matrix.n }}', 'skipped'], ['${{ matrix.n }}', 'skipped'], ['tes${{ a }}', 'skipped'], ['lint', 'skipped'], ['t${{ a }}', 'success']),
    `required job "test" is not in the run, but it may be listed as skipped under another name: "\${{ matrix.n }}", "tes\${{ a }}"\n${NO_TIME}`,
  ],
  ['a job has not finished', jobs(['test', null]), `required job "test" has not finished\n${NO_TIME}`],
  ['one of two jobs with the name failed', jobs(['test', 'success'], ['test', 'failure']), `required job "test" concluded failure\n${NO_TIME}`],
  ['two jobs have the name', jobs(['test', 'success'], ['test', 'success']), NO_TIME.replace('not proven: ', '')],
  ['only 4 earlier runs exist', earlier(history.slice(1)), FOUR_RUNS],
  ['an earlier run skipped the job', earlierJob({ name: 'test', conclusion: 'skipped', ...TIMES }), FOUR_RUNS],
  ['an earlier run has no such job', earlierJob({ name: 'build', conclusion: 'success', ...TIMES }), FOUR_RUNS],
  ['an earlier run has no job times', earlierJob({ name: 'test', conclusion: 'success' }), FOUR_TIMES],
  ['an earlier run comes from a fork', earlierWith({ from: 2 }), FOUR_RUNS],
  ['an earlier run saved no count', earlierWith({ saved: [] }), FOUR_COUNTS],
  ['an earlier run saved two counts', earlierWith({ saved: ['ci-trust-9f86d081-19', 'ci-trust-9f86d081-20'] }), FOUR_COUNTS],
  ['an earlier run saved the count of another job', earlierWith({ saved: ['ci-trust-20f65c28-19'] }), FOUR_COUNTS],
  ['an earlier run executed no tests', earlierWith({ executed: 0 }), FOUR_COUNTS],
  ['an earlier run has no list of artifacts', { [ARTIFACTS(100)]: '{}' }, FOUR_COUNTS],
  ['an earlier run has an incomplete list of artifacts', { ...earlier(history), ...artifacts(100, 2, ['ci-trust-9f86d081-19']), ...artifacts(100, 2, [], 2) }, FOUR_COUNTS],
  ['the artifacts of an earlier run cannot be loaded', { [ARTIFACTS(100)]: '' }, FOUR_COUNTS],
  ['an earlier run does not say where it comes from', { [EARLIER]: '{"workflow_runs":[{"id":100,"run_attempt":1}]}' }, FOUR_RUNS.replaceAll('4 of', '0 of')],
  ['the repository has no default branch', { '/repos/me/app': '{}' }, 'earlier runs: no default branch'],
  ['the default branch cannot be read', { '/repos/me/app': '' }, 'earlier runs: SyntaxError: Unexpected end of JSON input'],
  ['the list of earlier runs is an error', { [EARLIER]: '{"message":"no"}' }, 'earlier runs: not a list of runs'],
  ['an earlier run cannot be loaded', { [EARLIER]: '{"workflow_runs":[{"id":9,"run_attempt":3,"repository":{"id":1},"head_repository":{"id":1}}]}' }, 'earlier runs: Error: 404 /repos/me/app/actions/runs/9/attempts/3/jobs?per_page=100&page=1'],
  ['no step runs a known test command', { [WORKFLOW]: 'jobs: { test: { steps: [{ run: ./ci.sh }] } }' }, 'workflow file: no step without an "if:" runs a known test command, so a failure could go unseen'],
  ['the workflow file has no such job', { [WORKFLOW]: 'jobs: {}' }, 'workflow file: not exactly one job "test" with steps in the workflow'],
  ['the job list is an error', { [`${JOBS}1`]: '{"message":"no"}' }, `job list: not a list of jobs\n${NO_TIME}`],
  ['a page is missing', { ...page(1, 2, ['test', 'success']), ...page(2, 2) }, `job list: the response has 1 of 2 jobs\n${NO_TIME}`],
])('unknown when %s', async (_, changes, reason) => {
  // Without the time of the test job, no upload or test can be matched to it.
  const unmatched = `not proven: ${reason}`.includes(NO_TIME) ? `\n${NOT_UPLOADED}\n${NOT_THEN}` : '';
  const output = `unknown\nnot proven: ${reason}${unmatched}`;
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
  const output = `unknown\nnot proven: job list: Error: offline\nnot proven: workflow file: Error: offline\n${NO_TIME}\nnot proven: earlier runs: Error: offline\nnot proven: report: the uploads of this run cannot be read (Error: offline)`;
  expect(await main(args('healthy-jest'), () => Promise.reject(new Error('offline')))).toEqual({ output, code: 2 });
});

test('unknown when the report cannot be read and the job did not pass', async () => {
  const broken = args('healthy-jest').with(-1, 'tests/fixtures/README.md');
  const { output, code } = await main(broken, github('healthy-jest', jobs(['test', 'failure'])));
  expect(output).toMatch(/^unknown\nnot proven: required job "test" concluded failure\nnot proven: report: (?!missing|nothing).+$/);
  expect(code).toBe(2);
});

test('--test-command names a command that runs the tests', async () => {
  const custom = github('healthy-jest', { [WORKFLOW]: 'jobs: { test: { steps: [{ run: make ci }] } }' });
  expect((await main(args('healthy-jest'), custom)).code).toBe(2);
  expect(await main(args('healthy-jest', '--test-command', 'make ci'), custom)).toEqual(TRUSTED);
});

test('--require adds jobs, and a repeated name counts once', async () => {
  const more = ['--require', 'lint', '--require', 'lint', '--require', 'test'];
  expect((await main(args('healthy-jest', ...more), github('healthy-jest'))).output).toBe(
    'unknown\nnot proven: required job "lint" is not in the run',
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

test.each([
  ['in the first second of the test job', upload('healthy-jest', '2026-12-10T10:00:05Z')],
  ['in its last second', upload('healthy-jest', '2026-12-10T10:01:10Z')],
  ['on the second page', { ...artifacts(200, 2, ['log']), ...upload('healthy-jest', '2026-12-10T10:00:10Z', 2, 2) }],
])('a report uploaded %s is trusted', async (_, changes) => {
  expect(await main(args('healthy-jest'), github('healthy-jest', changes))).toEqual(TRUSTED);
});

test.each([
  ['before the test job', upload('healthy-jest', '2026-12-10T10:00:04Z'), NOT_UPLOADED],
  ['after the test job', upload('healthy-jest', '2026-12-10T10:01:11Z'), NOT_UPLOADED],
  ['at an unknown time', upload('healthy-jest', ''), NOT_UPLOADED],
  ['with other contents', upload('healthy-vitest', '2026-12-10T10:00:10Z'), NOT_UPLOADED],
  ['never', artifacts(200, 0, []), NOT_UPLOADED],
  ['in an incomplete list', { ...upload('healthy-jest', '2026-12-10T10:00:10Z', 1, 2), ...artifacts(200, 2, [], 2) }, 'not proven: report: the uploads of this run cannot be read (the response has 1 of 2 artifacts)'],
  ['in a list that is an error', { [ARTIFACTS(200)]: '{}' }, 'not proven: report: the uploads of this run cannot be read (not a list of artifacts)'],
])('a report uploaded %s is not trusted', async (_, changes, line) => {
  expect(await main(args('healthy-jest'), github('healthy-jest', changes))).toEqual({ output: `unknown\n${line}`, code: 2 });
});

test('an old report is not trusted although this run uploaded it', async () => {
  // Earlier runs as short as this one, so that R4 stays quiet.
  const job = { name: 'test', conclusion: 'success', started_at: '2026-12-01T10:00:00Z', completed_at: '2026-12-01T10:00:10Z' };
  const quick = earlier(history.map((run, index) => ({ ...run, jobs: [{ ...job, run_id: index + 1 }] })));
  expect(await main(args('r4-too-fast'), github('r4-too-fast', quick))).toEqual({
    output: `unknown\nnot proven: workflow file: no step without an "if:" runs a known test command, so a failure could go unseen\n${NOT_THEN}`,
    code: 2,
  });
});

test('forks do not push the 10 newest own runs out of the history', async () => {
  const runs = Array.from({ length: 22 }, (_, index): Run => ({
    jobs: [{ ...history[0].jobs[0], run_id: index + 1 }], executed: index < 20 ? 19 : 1000, from: index % 2,
  }));
  expect((await main(args('r3-fewer-tests'), github('r3-fewer-tests', earlier(runs)))).output).toContain('below 19, the median of 10 earlier runs');
});

const V2 = 'ci-trust-6ad505f2';
const v2 = earlier(history.map((run) => ({ ...run, saved: [`${V2}-${String(run.executed)}`] })));

test.each(['r3-fewer-tests', 'r4-too-fast'])('%s: a new baseline ignores the runs before it, and an old one does not', async (fixture) => {
  const verdict = async (changes = {}) => (await main(args(fixture, '--baseline', 'v2'), github(fixture, changes))).output;
  expect(await verdict()).toMatch(new RegExp(`^unknown\n(.+\n)*not proven: ${FOUR_RUNS.replaceAll('4 of', '0 of')}`));
  expect(await verdict(v2)).toMatch(/^suspicious\nR[34]: /);
});

test('the Action compares only runs with its baseline', async () => {
  const code = async (BASELINE: string) => (await action({ ...inputs('r3-fewer-tests'), BASELINE }, github('r3-fewer-tests'))).code;
  expect(await code('')).toBe(1);
  expect(await code('v2')).toBe(0);
});

test('a run with the same baseline as 5 earlier ones is trusted', async () => {
  expect(await main(args('healthy-jest', '--baseline', 'v2'), github('healthy-jest', v2))).toEqual(TRUSTED);
});

test('counts with a baseline are not compared with a run that has none', async () => {
  const { output } = await main(args('healthy-jest'), github('healthy-jest', v2));
  expect(output).toBe(`unknown\nnot proven: ${FOUR_COUNTS.replace('4 of', '0 of')}`);
});

test('a count on the second page of artifacts is found', async () => {
  const pages = { ...artifacts(100, 2, ['junit.xml']), ...artifacts(100, 2, ['ci-trust-9f86d081-19'], 2) };
  expect(await main(args('healthy-jest'), github('healthy-jest', pages))).toEqual(TRUSTED);
});

test('text from strangers cannot pass a runner command', async () => {
  const get = github('healthy-jest', jobs(['test', 'x\r\n::error::owned\u2028\u202e##[error]']));
  const { output } = await main(args('healthy-jest'), get);
  expect((await main(args('healthy-jest', '--json'), get)).output).toContain('"required job \\"test\\" concluded x ::error::owned # #[error]"');
  expect(output).toBe('unknown\nnot proven: required job "test" concluded x ::error::owned # #[error]');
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
