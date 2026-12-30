import { jobsNamed, onlyJob, type Job, type RunJobs } from './github/jobs.ts';
import type { Earlier, LoadedRun } from './github/run.ts';
import type { Uploads } from './github/uploads.ts';
import { standsFor } from './job-name.ts';
import type { Report } from './report/junit.ts';
import { fewerTests } from './rules/fewer-tests.ts';
import type { Finding } from './rules/finding.ts';
import { hiddenFailure, unprovenCommands } from './rules/hidden-failure.ts';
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
  /** What keeps the verdict from being `trusted` when no rule fired. */
  unproven: string[];
}

export function check(testJob: string, otherJobs: string[], { run, steps, earlier, uploads, report }: Evidence, testCommand?: string): Result {
  const required = [...new Set([testJob, ...otherJobs])];
  const testJobs = jobsNamed(run, testJob);
  const passed = testJobs.length > 0 && testJobs.every((job) => job.conclusion === 'success');
  const conclusion = passed ? 'success' : 'not success';
  const timed = onlyJob(run, testJob);

  const findings = [
    skippedJob(required, run),
    hiddenFailure(conclusion, steps, report, testCommand),
    fewerTests(report, earlier),
    tooFast(timed, earlier),
    nothingRan(report),
    noReport(conclusion, report),
  ].filter((finding) => finding !== undefined);
  const unproven = [
    ...(run.status === 'read' ? required.flatMap((name) => unprovenJob(name, run)) : [`job list: ${run.reason}`]),
    ...(steps.status === 'read' ? unprovenCommands(steps.steps, testCommand) : [steps.reason]).map((reason) => `workflow file: ${reason}`),
    ...(timed?.seconds === undefined ? ['job time: the run does not have exactly one finished test job'] : []),
    ...unprovenHistory(earlier),
    ...unprovenReport(report, timed, uploads).map((reason) => `report: ${reason}`),
  ];
  if (findings.length > 0) return { verdict: 'suspicious', findings, unproven };
  return { verdict: unproven.length > 0 ? 'unknown' : 'trusted', findings, unproven };
}

function unprovenReport(report: Report, testJob: Job | undefined, uploads: Uploads): string[] {
  if (report.status !== 'read') return [report.status === 'missing' ? 'missing' : report.reason];
  if (uploads.status !== 'read') return [`the uploads of this run cannot be read (${uploads.reason})`];
  const { start = NaN, end = NaN } = testJob ?? {};
  const duringJob = (time: number) => time >= start && time <= end;
  const uploaded = uploads.files.some(({ digest, time }) => digest === `sha256:${String(report.sha256)}` && duringJob(time));
  return [
    ...(uploaded ? [] : ['nothing shows that this exact file was uploaded while the test job ran']),
    // An upload alone may be an old report, for example from a cache.
    ...(report.times?.every(duringJob) ? [] : ['not every test suite in it has a time at which the test job ran']),
  ];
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
  if (conclusions.length === 0) return [`required job "${name}" is not in the run${skippedInstead(name, run)}`];
  // A skipped job is R1's finding, not a missing input.
  const other = conclusions.filter((conclusion) => conclusion !== 'success' && conclusion !== 'skipped');
  return other.map((conclusion) => `required job "${name}" ${conclusion === null ? 'has not finished' : `concluded ${conclusion}`}`);
}

function skippedInstead(name: string, run: RunJobs): string {
  const skipped = run.status === 'read' ? run.jobs.filter((job) => job.conclusion === 'skipped' && standsFor(job.name, name)) : [];
  if (skipped.length === 0) return '';
  const names = new Set(skipped.map((job) => JSON.stringify(job.name)));
  return `, but it may be listed as skipped under another name: ${[...names].join(', ')}`;
}
