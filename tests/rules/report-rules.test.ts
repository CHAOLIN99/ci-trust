import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readReport } from '../../src/report/junit.ts';
import { noReport } from '../../src/rules/no-report.ts';
import { nothingRan } from '../../src/rules/nothing-ran.ts';

function findings(fixture: string) {
  const folder = `tests/fixtures/${fixture}`;
  const report = readReport(`${folder}/junit.xml`);
  const { jobs } = JSON.parse(readFileSync(`${folder}/jobs.json`, 'utf8')) as {
    jobs: { name: string; conclusion: string }[];
  };
  const conclusion = jobs.find((job) => job.name === 'test')?.conclusion ?? 'no test job';
  return [nothingRan(report), noReport(conclusion, report)].filter((finding) => finding !== undefined);
}

test.each([
  'healthy-pytest',
  'healthy-vitest',
  'healthy-jest',
  'r1-skipped-job',
  'r2-hidden-failure',
  'r3-fewer-tests',
  'r4-too-fast',
])('%s: neither R5 nor R6 fires', (fixture) => {
  expect(findings(fixture)).toEqual([]);
});

test('R5 fires when every test was skipped', () => {
  expect(findings('r5-nothing-ran')).toEqual([
    { rule: 'R5', evidence: '0 of 20 tests in the report were executed' },
  ]);
});

test('R6 fires when the job passed without a report', () => {
  expect(findings('r6-no-report')).toEqual([
    { rule: 'R6', evidence: 'the test job passed but its report is missing' },
  ]);
});

test('R6 fires when the job passed and the report is broken', () => {
  expect(noReport('success', { status: 'unreadable', reason: 'invalid XML' })).toEqual({
    rule: 'R6',
    evidence: 'the test job passed but its report cannot be read (invalid XML)',
  });
});
