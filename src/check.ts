import { jobsNamed, onlyJob, type RunJobs } from './github/jobs.ts';
import type { Earlier, LoadedRun } from './github/run.ts';
import type { Report } from './report/junit.ts';
import { fewerTests } from './rules/fewer-tests.ts';
import type { Finding } from './rules/finding.ts';
import { hiddenFailure } from './rules/hidden-failure.ts';
import { noReport } from './rules/no-report.ts';
import { nothingRan } from './rules/nothing-ran.ts';
import { skippedJob } from './rules/skipped-job.ts';
import { tooFast } from './rules/too-fast.ts';
import { MIN_RUNS } from './rules/usual.ts';
import type { Verdict } from './verdict.ts';

interface Evidence extends LoadedRun {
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
  const testJobs = jobsNamed(run, testJob);
  const passed = testJobs.length > 0 && testJobs.every((job) => job.conclusion === 'success');
  const conclusion = passed ? 'success' : 'not success';
  const timed = onlyJob(run, testJob);

  const findings = [
    skippedJob(required, run),
    hiddenFailure(conclusion, steps, report),
    fewerTests(report, earlier),
    tooFast(timed, earlier),
    nothingRan(report),
    noReport(conclusion, report),
  ].filter((finding) => finding !== undefined);
  const unproven = [
    ...(run.status === 'read' ? required.flatMap((name) => unprovenJob(name, run)) : [`job list: ${run.reason}`]),
    ...(steps.status === 'read' ? [] : [`workflow file: ${steps.reason}`]),
    ...(timed?.seconds === undefined ? ['job time: the run does not have exactly one finished test job'] : []),
    ...unprovenHistory(earlier),
    `report: ${unprovenReport(report)}`,
  ];
  return { verdict: findings.length > 0 ? 'suspicious' : 'unknown', findings, unproven };
}

function unprovenReport(report: Report): string {
  // Nothing is `trusted` before the report is tied to the run (PLAN.md, M2).
  if (report.status === 'read') return 'nothing shows that it came from this run';
  return report.status === 'missing' ? 'missing' : report.reason;
}

function unprovenHistory(earlier: Earlier): string[] {
  if (earlier.status !== 'read') return [`earlier runs: ${earlier.reason}`];
  const history = Object.entries({ 'job time': earlier.seconds.length, 'number of tests': earlier.counts.length });
  return history
    .filter(([, found]) => found < MIN_RUNS)
    .map(([name, found]) => `${name}: not enough history, ${String(found)} of ${String(MIN_RUNS)} earlier runs`);
}

function unprovenJob(name: string, run: RunJobs): string[] {
  const conclusions = jobsNamed(run, name).map((job) => job.conclusion);
  if (conclusions.length === 0) return [`required job "${name}" is not in the run`];
  // A skipped job is R1's finding, not a missing input.
  const other = conclusions.filter((conclusion) => conclusion !== 'success' && conclusion !== 'skipped');
  return other.map((conclusion) => `required job "${name}" ${conclusion === null ? 'has not finished' : `concluded ${conclusion}`}`);
}
