import { field } from '../field.ts';

interface Job {
  name: string;
  /** Null while the job is queued or running. */
  conclusion: string | null;
}

export type RunJobs = { status: 'unreadable'; reason: string } | { status: 'read'; jobs: Job[] };

/** Takes GitHub's "list jobs for a workflow run" response, already parsed. */
export function readJobs(response: unknown): RunJobs {
  const jobs = field(response, 'jobs');
  if (!Array.isArray(jobs) || !jobs.every(isJob)) return { status: 'unreadable', reason: 'not a list of jobs' };

  // GitHub returns 30 jobs per page by default, and a skipped job may be on a later page.
  const total = field(response, 'total_count');
  if (total !== jobs.length) {
    return { status: 'unreadable', reason: `the response has ${String(jobs.length)} of ${String(total)} jobs` };
  }
  return { status: 'read', jobs: jobs.map(({ name, conclusion }) => ({ name, conclusion })) };
}

function isJob(job: unknown): job is Job {
  const conclusion = field(job, 'conclusion');
  return typeof field(job, 'name') === 'string' && (conclusion === null || typeof conclusion === 'string');
}
