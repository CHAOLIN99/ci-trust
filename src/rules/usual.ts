/** With fewer earlier runs than this there is nothing usual to compare with. */
export const MIN_RUNS = 5;

/** The median, or undefined when there is not enough history. */
export function usual(numbers: number[]): number | undefined {
  if (numbers.length < MIN_RUNS) return undefined;
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return middle.reduce((sum, number) => sum + number, 0) / middle.length;
}
