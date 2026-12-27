import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { onlyJob, readJobs } from '../../src/github/jobs.ts';
import { tooFast } from '../../src/rules/too-fast.ts';

const testJob = (jobs: unknown) => onlyJob(readJobs(jobs), 'test');
const history = JSON.parse(readFileSync('tests/fixtures/history.json', 'utf8')) as { jobs: unknown[] }[];
const seconds = history.map(({ jobs }) => testJob({ total_count: jobs.length, jobs })?.seconds ?? NaN);
const onFixture = (name: string) =>
  tooFast(testJob(JSON.parse(readFileSync(`tests/fixtures/${name}/jobs.json`, 'utf8'))), { status: 'read', seconds, counts: [] });
const took = (time: number | undefined, earlier: number[], conclusion = 'success') =>
  tooFast({ name: 'test', conclusion, seconds: time }, { status: 'read', seconds: earlier, counts: [] });

test.each([
  ['r4-too-fast', 9],
  ['r1-skipped-job', 0],
])('%s: fires', (fixture, time) => {
  const evidence = `the test job took ${String(time)} s, under 25% of 61 s, the median of 5 earlier runs`;
  expect(onFixture(fixture)).toEqual({ rule: 'R4', evidence });
});

test.each(['healthy-pytest', 'healthy-vitest', 'healthy-jest', 'r2-hidden-failure', 'r3-fewer-tests', 'r5-nothing-ran', 'r6-no-report'])(
  '%s: R4 does not fire',
  (fixture) => {
    expect(onFixture(fixture)).toBeUndefined();
  },
);

test('exactly 25% of the median is not too fast', () => {
  expect(took(10, [40, 40, 40, 40, 40])).toBeUndefined();
  expect(took(9, [40, 40, 40, 40, 40])?.rule).toBe('R4');
});

test('one very slow run does not move the median, which is taken in numeric order', () => {
  expect(took(2, [7, 8, 9, 10, 100])?.evidence).toContain('under 25% of 9 s');
  expect(took(3, [100, 9, 21, 22, 9000, 23])?.evidence).toContain('under 25% of 22.5 s, the median of 6 earlier runs');
});

test.each([
  ['there are only 4 earlier runs', took(1, [40, 40, 40, 40])],
  ['the job failed', took(1, [40, 40, 40, 40, 40], 'failure')],
  ['the job time is not known', took(undefined, [40, 40, 40, 40, 40])],
  ['the run has no such job', tooFast(undefined, { status: 'read', seconds, counts: [] })],
  ['the earlier runs cannot be read', tooFast({ name: 'test', conclusion: 'success', seconds: 1 }, { status: 'unreadable', reason: '' })],
])('does not fire when %s', (_, finding) => {
  expect(finding).toBeUndefined();
});
