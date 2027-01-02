import { field } from '../src/field.ts';
import { jobsNamed, onlyJob } from '../src/github/jobs.ts';
import { loadRun, type Get } from '../src/github/run.ts';
import type { Finding } from '../src/rules/finding.ts';
import { hiddenFailure, unprovenCommands } from '../src/rules/hidden-failure.ts';
import { skippedJob } from '../src/rules/skipped-job.ts';
import { tooFast } from '../src/rules/too-fast.ts';
import { usual } from '../src/rules/usual.ts';
import type { JobSteps } from '../src/workflow/steps.ts';
import type { Target } from './targets.ts';

const RUNS = 50;

export interface Row {
  url: string;
  event: string;
  /** How many jobs have the test job's name. Without exactly one, there is no conclusion and no time. */
  jobs: number;
  conclusion?: string | null;
  /** GitHub lists a skipped matrix or called workflow under another name, so an absent test job may be one of these. */
  skipped: string[];
  seconds?: number | undefined;
  /** How many earlier runs R4 could compare with. */
  history: number;
  /** Their median time, so that other R4 limits can be tried without new requests. */
  usual?: number | undefined;
  findings: Finding[];
  /** Whether a known test command was found; without one, R2 cannot fire. */
  recognized: boolean;
  /** Why the workflow file does not prove that the tests ran. */
  unproven: string[];
}

/** Runs the rules that need no test report on the newest green runs of one repo. */
export async function measure({ repo, workflow, job }: Target, get: Get): Promise<Row[]> {
  // Only R3 and `trusted` need the uploads, and neither is measured here.
  const { read, failures } = reader(get, () => Promise.resolve('{"total_count":0,"artifacts":[]}'));
  const rows: Row[] = [];
  for (const listed of await newestRuns(get, repo, workflow)) {
    const { run, steps, earlier } = await loadRun(read, repo, String(field(listed, 'id')), job, '');
    // Left in, a gap would look like a repo that ci-trust cannot read.
    if (failures.length > 0 || run.status !== 'read' || earlier.status !== 'read') {
      throw unread(repo, listed, failures);
    }

    const testJob = onlyJob(run, job);
    rows.push({
      url: runLink(listed),
      event: String(field(listed, 'event')),
      jobs: jobsNamed(run, job).length,
      ...(testJob && { conclusion: testJob.conclusion, seconds: testJob.seconds }),
      skipped: run.jobs.filter(({ conclusion }) => conclusion === 'skipped').map(({ name }) => name),
      history: earlier.seconds.length,
      usual: usual(earlier.seconds),
      findings: [
        skippedJob([job], run),
        hiddenFailure('', steps, { status: 'missing' }),
        tooFast(testJob, earlier),
      ].filter((finding) => finding !== undefined),
      recognized: hasTestCommand(steps),
      unproven: steps.status === 'read' ? unprovenCommands(steps.steps) : [steps.reason],
    });
  }
  return rows;
}

export async function newestRuns(get: Get, repo: string, workflow: string): Promise<unknown[]> {
  const response: unknown = JSON.parse(await get(`/repos/${repo}/actions/workflows/${workflow}/runs?status=success&per_page=${String(RUNS)}`));
  const runs = field(response, 'workflow_runs');
  // GitHub sometimes leaves runs out of a filtered list.
  if (!Array.isArray(runs) || runs.length !== RUNS) throw new Error(`${repo}: GitHub did not list ${String(RUNS)} green runs; try again`);
  return runs as unknown[];
}

export function unread(repo: string, listed: unknown, failures: string[]): Error {
  return new Error(`${repo}: ${String(field(listed, 'html_url'))} was not read in full: ${failures.join('; ') || 'not a list of jobs or runs'}`);
}

/** With the attempt, because a later rerun changes what the plain link shows. */
export function runLink(listed: unknown): string {
  return `${String(field(listed, 'html_url'))}/attempts/${String(field(listed, 'run_attempt'))}`;
}

/** R2 fires on every test command that may fail, so it finds them when every step is marked that way. */
function hasTestCommand(job: JobSteps): boolean {
  if (job.status !== 'read') return false;
  const steps = job.steps.map((step) => ({ ...step, continueOnError: true }));
  return hiddenFailure('', { status: 'read', steps }, { status: 'missing' }) !== undefined;
}

/** Asks for each path once, because neighbouring runs share most of their history. */
export function reader(get: Get, uploads: Get): { read: Get; failures: string[] } {
  const answers = new Map<string, Promise<string>>();
  const failures: string[] = [];
  const read = (path: string) => {
    const answer = answers.get(path) ?? patient(path.includes('/artifacts?') ? uploads : get, path).then((body) => complete(path, body)).catch((error: unknown) => {
      // A workflow file can be gone, for example with the fork it came from.
      if (!(path.includes('/contents/') && String(error).includes('answered 404'))) failures.push(String(error));
      throw error;
    });
    answers.set(path, answer);
    return answer;
  };
  return { read, failures };
}

/** GitHub can answer 502 while it puts together a long list from an old run, and have it ready a moment later. */
async function patient(get: Get, path: string): Promise<string> {
  for (let seconds = 1; ; seconds *= 4) {
    try {
      return await get(path);
    } catch (error) {
      if (seconds > 16 || !/answered 5\d\d/.test(String(error))) throw error;
      await new Promise((resolve) => setTimeout(resolve, seconds * 1000));
    }
  }
}

/** ci-trust answers "not enough history" after a short list, but here it would be counted as a fact about the repo. */
function complete(path: string, body: string): string {
  const name = /\/(jobs|runs)\?/.exec(path)?.[1];
  if (name === undefined) return body;
  const response: unknown = JSON.parse(body);
  const items = field(response, name === 'jobs' ? 'jobs' : 'workflow_runs');
  const total = Number(field(response, 'total_count'));
  // Jobs are read page by page until all are there, so an empty page means that some are missing.
  const whole = Array.isArray(items) && (name === 'jobs' ? items.length > 0 : items.length === Math.min(100, total));
  if (!whole) throw new Error(`incomplete answer for ${path}`);
  return body;
}
