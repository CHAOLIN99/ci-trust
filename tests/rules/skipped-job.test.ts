import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readJobs } from '../../src/github/jobs.ts';
import { skippedJob } from '../../src/rules/skipped-job.ts';

const onFixture = (name: string, required: string[]) =>
  skippedJob(required, readJobs(JSON.parse(readFileSync(`tests/fixtures/${name}/jobs.json`, 'utf8'))));

test('fires when a required job was skipped', () => {
  expect(onFixture('r1-skipped-job', ['changes', 'test'])).toEqual({
    rule: 'R1',
    evidence: 'skipped, which GitHub reports as success: "test"',
  });
});

test('a skipped job that is not required is left alone', () => {
  expect(onFixture('r1-skipped-job', ['changes'])).toBeUndefined();
});

test.each([
  'healthy-pytest',
  'healthy-vitest',
  'healthy-jest',
  'r2-hidden-failure',
  'r3-fewer-tests',
  'r4-too-fast',
  'r5-nothing-ran',
  'r6-no-report',
])('%s: R1 does not fire', (fixture) => {
  expect(onFixture(fixture, ['test'])).toBeUndefined();
});

test('names every skipped required job, on one line', () => {
  const jobs = ['a\nb', 'lint'].map((name) => ({ name, conclusion: 'skipped' }));
  expect(skippedJob(['a\nb', 'lint'], { status: 'read', jobs })?.evidence).toBe(
    String.raw`skipped, which GitHub reports as success: "a\nb", "lint"`,
  );
});

test('fires when only the second of two jobs with the same name was skipped', () => {
  const jobs = ['success', 'skipped'].map((conclusion) => ({ name: 'test', conclusion }));
  expect(skippedJob(['test'], { status: 'read', jobs })?.rule).toBe('R1');
});

test('an unreadable response alone is not a finding', () => {
  expect(skippedJob(['test'], { status: 'unreadable', reason: '' })).toBeUndefined();
});
