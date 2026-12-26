import { expect, test } from 'vitest';
import { readJobs } from '../../src/github/jobs.ts';

test('returns the name and conclusion of each job', () => {
  const response = {
    total_count: 2,
    jobs: [
      { id: 1, name: 'test', conclusion: 'skipped' },
      { id: 2, name: 'build', conclusion: null },
    ],
  };
  expect(readJobs(response)).toEqual({
    status: 'read',
    jobs: [
      { name: 'test', conclusion: 'skipped' },
      { name: 'build', conclusion: null },
    ],
  });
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
