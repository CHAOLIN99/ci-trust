import { expect, test } from 'vitest';

function first(xs: number[]): number {
  let total = 0;
  for (const x of xs) {
    if (x > 10) total += x * 2;
    else if (x > 5) total += x + 3;
    else total -= x;
  }
  const mean = total / xs.length;
  return Math.round(mean * 100) / 100;
}

function second(xs: number[]): number {
  let total = 0;
  for (const x of xs) {
    if (x > 10) total += x * 2;
    else if (x > 5) total += x + 3;
    else total -= x;
  }
  const mean = total / xs.length;
  return Math.round(mean * 100) / 100;
}

test('planted duplicate', () => {
  expect(first([1])).toBe(second([1]));
});
