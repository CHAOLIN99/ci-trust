import { expect, test } from 'vitest';
import { fits, standsFor } from '../src/job-name.ts';

test.each([
  ['test', 'test', true],
  ['test', 'tests', false],
  ['test (${{ matrix.py }})', 'test (3.12)', true],
  ['test (${{ matrix.py }})', 'lint (3.12)', false],
  ['test (${{ matrix.py }})', 'test (3.12) on linux', false],
  ['${{ matrix.os }}', 'linux', true],
  ['${{ a }}, ${{ b }}, ${{ c }}!', '1, 2, 3!', true],
  ['${{ a }}, ${{ b }}, ${{ c }}!', '1, 2!', false],
  ['${{ a }}-${{ b }}', '-2', true],
  ['a${{ x }}ba', 'aba', true],
  ['ab${{ x }}ba', 'aba', false],
  ["${{ x && '}}' }} tests", 'unit tests', true],
])('%s fits %s: %s', (template, name, expected) => {
  expect(fits(template, name)).toBe(expected);
});

test.each([
  ['test', 'test (3.12)', true],
  ['test', 'test / unit', true],
  ['test', 'test (3.12) / unit', true],
  ['test ${{ matrix.py }}', 'test 3.12 / unit', true],
  ['test (${{ matrix.py }})', 'test (3.12)', true],
  ['test', 'test 3.12', false],
  ['test', 'test-e2e (3.12)', false],
])('skipped "%s" stands for "%s": %s', (listed, name, expected) => {
  expect(standsFor(listed, name)).toBe(expected);
});
