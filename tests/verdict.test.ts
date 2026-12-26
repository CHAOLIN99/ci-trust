import { expect, test } from 'vitest';
import { exitCode, type Verdict } from '../src/verdict.ts';

test.each<[Verdict, number]>([
  ['trusted', 0],
  ['suspicious', 1],
  ['unknown', 2],
])('%s exits with %i', (verdict, code) => {
  expect(exitCode(verdict)).toBe(code);
});
