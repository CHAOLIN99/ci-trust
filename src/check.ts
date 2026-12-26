import { onlyJob, type Job, type RunJobs } from './github/jobs.ts';
import type { Earlier } from './github/run.ts';
import type { Report } from './report/junit.ts';
import type { Finding } from './rules/finding.ts';
import { hiddenFailure } from './rules/hidden-failure.ts';
import { noReport } from './rules/no-report.ts';
import { nothingRan } from './rules/nothing-ran.ts';
import { skippedJob } from './rules/skipped-job.ts';
import { MIN_RUNS, tooFast } from './rules/too-fast.ts';
import type { Verdict } from './verdict.ts';
import type { JobSteps } from './workflow/steps.ts';

export interface Evidence {
  run: RunJobs;
  steps: JobSteps;
  earlier: Earlier;
  report: Report;
}

export interface Result {
  verdict: Verdict;
  findings: Finding[];
  /** Why the verdict is not `trusted`, even when no rule fired. */
  unproven: string[];
}

export function check(testJob: string, otherJobs: string[], { run, steps, earlier, report }: Evidence): Result {
  const required = [...new Set([testJob, ...otherJobs])];
  const testJobs = run.status === 'read' ? run.jobs.filter((job) => job.name === testJob) : [];
  const passed = testJobs.length > 0 && testJobs.every((job) => job.conclusion === 'success');
  const conclusion = passed ? 'success' : 'not success';

  const timed = onlyJob(run, testJob);

  const findings = [
    skippedJob(required, run),
    hiddenFailure(conclusion, steps, report),
    tooFast(timed, earlier),
    nothingRan(report),
    noReport(conclusion, report),
  ].filter((finding) => finding !== undefined);
  const unproven = [
    ...(run.status === 'read' ? required.flatMap((name) => unprovenJob(name, run.jobs)) : [`job list: ${run.reason}`]),
    ...(steps.status === 'read' ? [] : [`workflow file: ${steps.reason}`]),
    ...(report.status === 'read' ? [] : [`report: ${report.status === 'missing' ? 'missing' : report.reason}`]),
    ...unprovenTime(timed, earlier),
    // Nothing is `trusted` before R3 can compare them.
    'number of tests: not compared with earlier runs',
  ];
  return { verdict: findings.length > 0 ? 'suspicious' : 'unknown', findings, unproven };
}

function unprovenTime(job: Job | undefined, earlier: Earlier): string[] {
  if (job?.seconds === undefined) return ['job time: the run does not have exactly one finished test job'];
  if (earlier.status !== 'read') return [`earlier runs: ${earlier.reason}`];
  const found = earlier.seconds.length;
  return found < MIN_RUNS ? [`job time: not enough history, ${String(found)} of ${String(MIN_RUNS)} earlier runs`] : [];
}

function unprovenJob(name: string, jobs: { name: string; conclusion: string | null }[]): string[] {
  const conclusions = jobs.filter((job) => job.name === name).map((job) => job.conclusion);
  if (conclusions.length === 0) return [`required job "${name}" is not in the run`];
  // A skipped job is R1's finding, not a missing input.
  const other = conclusions.filter((conclusion) => conclusion !== 'success' && conclusion !== 'skipped');
  return other.map((conclusion) => `required job "${name}" ${conclusion === null ? 'has not finished' : `concluded ${conclusion}`}`);
}
