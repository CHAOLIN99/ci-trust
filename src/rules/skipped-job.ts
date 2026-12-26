import type { RunJobs } from '../github/jobs.ts';
import type { Finding } from './finding.ts';

export function skippedJob(required: string[], run: RunJobs): Finding | undefined {
  if (run.status !== 'read') return undefined;
  const skipped = required.filter((name) => run.jobs.some((job) => job.name === name && job.conclusion === 'skipped'));
  if (skipped.length === 0) return undefined;
  return { rule: 'R1', evidence: `skipped, which GitHub reports as success: ${skipped.map((name) => JSON.stringify(name)).join(', ')}` };
}
