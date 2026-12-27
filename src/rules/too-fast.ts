import type { Job } from '../github/jobs.ts';
import type { Earlier } from '../github/run.ts';
import type { Finding } from './finding.ts';
import { usual } from './usual.ts';

const MIN_SHARE = 0.25;

export function tooFast(job: Job | undefined, earlier: Earlier): Finding | undefined {
  // Only a job that GitHub shows as green can mislead; one that failed or was cancelled may well be quick.
  if (job?.seconds === undefined || (job.conclusion !== 'success' && job.conclusion !== 'skipped')) return undefined;
  if (earlier.status !== 'read') return undefined;
  const time = usual(earlier.seconds);
  if (time === undefined || job.seconds >= time * MIN_SHARE) return undefined;
  const runs = `the median of ${String(earlier.seconds.length)} earlier runs`;
  return { rule: 'R4', evidence: `the test job took ${String(job.seconds)} s, under 25% of ${String(time)} s, ${runs}` };
}
