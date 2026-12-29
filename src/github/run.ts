import { field } from '../field.ts';
import { readSteps, type JobSteps } from '../workflow/steps.ts';
import { onlyJob, readJobs, type RunJobs } from './jobs.ts';
import { readUploads, savedCount, type Uploads } from './uploads.ts';

/** Returns the body GitHub's API sends for a path, and throws unless the request succeeded. */
export type Get = (path: string) => Promise<string>;

/** From earlier default-branch runs where the test job passed: how long it took, and how many tests it executed. */
export type Earlier = { status: 'unreadable'; reason: string } | { status: 'read'; seconds: number[]; counts: number[] };

export interface LoadedRun {
  run: RunJobs;
  steps: JobSteps;
  earlier: Earlier;
  uploads: Uploads;
}

export async function loadRun(get: Get, repo: string, runId: string, testJob: string, baseline: string): Promise<LoadedRun> {
  const details = get(`/repos/${repo}/actions/runs/${runId}`).then((body): unknown => JSON.parse(body));
  // Loaded apart, so that a missing workflow file does not hide a skipped job.
  const [run, steps, earlier, uploads] = await Promise.all([
    details.then((run) => allJobs(get, repo, run)).catch(unreadable),
    details.then((run) => get(workflowPath(repo, run))).then((workflow) => readSteps(workflow, testJob)).catch(unreadable),
    details.then((run) => earlierRuns(get, repo, run, testJob, baseline)).catch(unreadable),
    details.then((run) => allUploads(get, repo, run)).catch(unreadable),
  ]);
  return { run, steps, earlier, uploads };
}

async function earlierRuns(get: Get, repo: string, run: unknown, testJob: string, baseline: string): Promise<Earlier> {
  const branch = field(JSON.parse(await get(`/repos/${repo}`)), 'default_branch');
  if (typeof branch !== 'string') return { status: 'unreadable', reason: 'no default branch' };
  const before = `<${String(field(run, 'created_at'))}`;
  const query = `branch=${encodeURIComponent(branch)}&status=success&per_page=100&created=${encodeURIComponent(before)}`;
  const response: unknown = JSON.parse(await get(`/repos/${repo}/actions/workflows/${String(field(run, 'workflow_id'))}/runs?${query}`));
  const runs = field(response, 'workflow_runs');
  if (!Array.isArray(runs)) return { status: 'unreadable', reason: 'not a list of runs' };

  const passed = await Promise.all(runs.filter(isOwn).slice(0, 10).map(async (earlier: unknown) => {
    const [jobs, uploads] = await Promise.all([
      allJobs(get, repo, earlier),
      // R4 needs only the jobs, so a failure here costs this run's count and not its time.
      allUploads(get, repo, earlier).catch(unreadable),
    ]);
    const job = onlyJob(jobs, testJob);
    if (job?.conclusion !== 'success') return undefined;
    const count = savedCount(uploads, testJob, baseline);
    // Only the name of its count shows which baseline a run had, so without one its time may be from before the change.
    return baseline !== '' && count === undefined ? undefined : { seconds: job.seconds, count };
  }));
  return {
    status: 'read',
    seconds: passed.map((run) => run?.seconds).filter((time) => time !== undefined),
    counts: passed.map((run) => run?.count).filter((count) => count !== undefined),
  };
}

/** A pull request from a fork can come from a branch that has the default branch's name. */
function isOwn(run: unknown): boolean {
  const source = field(field(run, 'head_repository'), 'id');
  return source !== undefined && source === field(field(run, 'repository'), 'id');
}

function unreadable(error: unknown) {
  return { status: 'unreadable' as const, reason: String(error) };
}

function workflowPath(repo: string, run: unknown): string {
  // The author of a workflow picks its file name, which may hold a `?` or `#`.
  const file = String(field(run, 'path')).split('/').map(encodeURIComponent).join('/');
  return `/repos/${repo}/contents/${file}?ref=${encodeURIComponent(String(field(run, 'head_sha')))}`;
}

function runPath(repo: string, run: unknown): string {
  return `/repos/${repo}/actions/runs/${String(field(run, 'id'))}`;
}

async function allJobs(get: Get, repo: string, run: unknown): Promise<RunJobs> {
  return readJobs(await listAll(get, `${runPath(repo, run)}/attempts/${String(field(run, 'run_attempt'))}/jobs`, 'jobs'));
}

async function allUploads(get: Get, repo: string, run: unknown): Promise<Uploads> {
  return readUploads(await listAll(get, `${runPath(repo, run)}/artifacts`, 'artifacts'));
}

/** Joins all pages of a list into one response. */
async function listAll(get: Get, path: string, name: string): Promise<unknown> {
  const items: unknown[] = [];
  for (let page = 1; ; page += 1) {
    const response: unknown = JSON.parse(await get(`${path}?per_page=100&page=${String(page)}`));
    const batch = field(response, name);
    if (!Array.isArray(batch)) return response;
    items.push(...(batch as unknown[]));
    const total = field(response, 'total_count');
    if (batch.length === 0 || items.length === total) return { total_count: total, [name]: items };
  }
}
