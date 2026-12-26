import type { Job } from '../github/jobs.ts';
import type { Earlier } from '../github/run.ts';
import type { Finding } from './finding.ts';

/** With fewer earlier runs than this there is no usual time to compare with. */
export const MIN_RUNS = 5;
const MIN_SHARE = 0.25;

export function tooFast(job: Job | undefined, earlier: Earlier): Finding | undefined {
  // Only a job that GitHub shows as green can mislead; one that failed or was cancelled may well be quick.
  if (job?.seconds === undefined || (job.conclusion !== 'success' && job.conclusion !== 'skipped')) return undefined;
  if (earlier.status !== 'read' || earlier.seconds.length < MIN_RUNS) return undefined;
  const usual = median(earlier.seconds);
  if (job.seconds >= usual * MIN_SHARE) return undefined;
  const runs = `the median of ${String(earlier.seconds.length)} earlier runs`;
  return { rule: 'R4', evidence: `the test job took ${String(job.seconds)} s, under 25% of ${String(usual)} s, ${runs}` };
}

function median(numbers: number[]): number {
  const sorted = numbers.toSorted((a, b) => a - b);
  const middle = sorted.slice(Math.ceil(sorted.length / 2) - 1, Math.floor(sorted.length / 2) + 1);
  return middle.reduce((sum, number) => sum + number, 0) / middle.length;
}
