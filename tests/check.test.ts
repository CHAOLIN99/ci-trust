import { expect, test } from 'vitest';
import { check } from '../src/check.ts';

const evidence = (times?: number[]): Parameters<typeof check>[2] => ({
  run: { status: 'read', jobs: [{ name: 'test', conclusion: 'success', start: 1000, end: 9000, seconds: 8 }] },
  steps: { status: 'read', steps: [{ name: 'Test', run: 'npm test', continueOnError: false, conditional: false }] },
  earlier: { status: 'read', seconds: [8, 8, 8, 8, 8], counts: [20, 20, 20, 20, 20] },
  uploads: { status: 'read', files: [{ name: 'junit.xml', digest: 'sha256:a', time: 8000 }] },
  report: { status: 'read', total: 20, executed: 20, failed: 0, sha256: 'a', ...(times && { times }) },
});

test.each([
  ['every suite ran during the job', [1000, 9000], 'trusted'],
  ['one of two suites is old', [5000, 999], 'unknown'],
  ['one of two suites has no time', [NaN, 5000], 'unknown'],
  ['a suite is newer than the job', [9001], 'unknown'],
  ['the times were not read', undefined, 'unknown'],
])('%s', (_, times, verdict) => {
  expect(check('test', [], evidence(times)).verdict).toBe(verdict);
});
