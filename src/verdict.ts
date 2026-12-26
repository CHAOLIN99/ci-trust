export type Verdict = 'trusted' | 'suspicious' | 'unknown';

const EXIT_CODES: Record<Verdict, number> = { trusted: 0, suspicious: 1, unknown: 2 };

export function exitCode(verdict: Verdict): number {
  return EXIT_CODES[verdict];
}
export const neverUsed = 1;
