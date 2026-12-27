import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readReport } from '../../src/report/junit.ts';
import { fewerTests } from '../../src/rules/fewer-tests.ts';

const history = JSON.parse(readFileSync('tests/fixtures/history.json', 'utf8')) as { executed: number }[];
const counts = history.map(({ executed }) => executed);
const onFixture = (name: string) =>
  fewerTests(readReport(`tests/fixtures/${name}/junit.xml`), { status: 'read', seconds: [], counts });
const ran = (executed: number, earlier: number[]) =>
  fewerTests({ status: 'read', total: 1000, executed, failed: 0 }, { status: 'read', seconds: [], counts: earlier });

test.each([
  ['r3-fewer-tests', 8],
  ['r5-nothing-ran', 0],
])('%s: fires', (fixture, executed) => {
  const evidence = `${String(executed)} tests were executed, more than 30% below 19, the median of 5 earlier runs`;
  expect(onFixture(fixture)).toEqual({ rule: 'R3', evidence });
});

test.each(['healthy-pytest', 'healthy-vitest', 'healthy-jest', 'r1-skipped-job', 'r2-hidden-failure', 'r4-too-fast', 'r6-no-report'])(
  '%s: R3 does not fire',
  (fixture) => {
    expect(onFixture(fixture)).toBeUndefined();
  },
);

test('exactly 30% below the median is not too few', () => {
  expect(ran(7, [10, 10, 10, 10, 10])).toBeUndefined();
  expect(ran(6, [10, 10, 10, 10, 10])?.rule).toBe('R3');
});

test('does not fire with only 4 earlier runs, or when they cannot be read', () => {
  expect(ran(1, [40, 40, 40, 40])).toBeUndefined();
  expect(fewerTests({ status: 'read', total: 1, executed: 1, failed: 0 }, { status: 'unreadable', reason: '' })).toBeUndefined();
});
