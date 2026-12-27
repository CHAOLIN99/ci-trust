import { expect, test } from 'vitest';
import { readJobs } from '../../src/github/jobs.ts';

test('returns the name, the conclusion and, once finished, the time of each job', () => {
  const response = {
    total_count: 2,
    jobs: [
      { id: 1, name: 'test', conclusion: 'skipped', started_at: '2026-12-10T10:00:12Z', completed_at: '2026-12-10T10:01:14Z' },
      { id: 2, name: 'build', conclusion: null, started_at: '2026-12-10T10:00:12Z', completed_at: null },
    ],
  };
  expect(readJobs(response)).toEqual({
    status: 'read',
    jobs: [
      { name: 'test', conclusion: 'skipped', seconds: 62, start: Date.UTC(2026, 11, 10, 10, 0, 12), end: Date.UTC(2026, 11, 10, 10, 1, 14) },
      { name: 'build', conclusion: null },
    ],
  });
});

test('a skipped job that ends before it starts took 0 s', () => {
  const job = { name: 'lint', conclusion: 'skipped', started_at: '2026-12-26T04:38:56Z', completed_at: '2026-12-26T04:38:55Z' };
  expect(readJobs({ total_count: 1, jobs: [job] })).toMatchObject({ jobs: [{ seconds: 0 }] });
});

test('one page of several is unreadable', () => {
  expect(readJobs({ total_count: 31, jobs: [{ name: 'test', conclusion: 'success' }] })).toEqual({
    status: 'unreadable',
    reason: 'the response has 1 of 31 jobs',
  });
});

test('a list without a total is unreadable, because it may be one page', () => {
  expect(readJobs({ jobs: [{ name: 'test', conclusion: 'success' }] }).status).toBe('unreadable');
});

test.each([
  ['an API error', { message: 'Not Found' }],
  ['no response', undefined],
  ['a job without a name', { total_count: 1, jobs: [{ conclusion: 'skipped' }] }],
  ['a job without a conclusion after a good one', { total_count: 2, jobs: [{ name: 'build', conclusion: 'success' }, { name: 'test' }] }],
])('%s is unreadable', (_, response) => {
  expect(readJobs(response)).toEqual({ status: 'unreadable', reason: 'not a list of jobs' });
});
