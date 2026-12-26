import { field } from '../field.ts';

export interface Job {
  name: string;
  /** Null while the job is queued or running. */
  conclusion: string | null;
  /** Absent when GitHub gave no start or end time. */
  seconds?: number | undefined;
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
  return { status: 'read', jobs: jobs.map((job) => ({ name: job.name, conclusion: job.conclusion, seconds: seconds(job) })) };
}

export function jobsNamed(run: RunJobs, name: string): Job[] {
  return run.status === 'read' ? run.jobs.filter((job) => job.name === name) : [];
}

/** The job with this name, unless several share it: then nothing tells which one is meant. */
export function onlyJob(run: RunJobs, name: string): Job | undefined {
  const [job, ...others] = jobsNamed(run, name);
  return others.length === 0 ? job : undefined;
}

function seconds(job: unknown): number | undefined {
  const [start, end] = ['started_at', 'completed_at'].map((name) => Date.parse(String(field(job, name))));
  // GitHub sometimes ends a skipped job a second before its start.
  const time = Math.max(0, (Number(end) - Number(start)) / 1000);
  return Number.isNaN(time) ? undefined : time;
}

function isJob(job: unknown): job is Job {
  const conclusion = field(job, 'conclusion');
  return typeof field(job, 'name') === 'string' && (conclusion === null || typeof conclusion === 'string');
}
