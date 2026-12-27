import { field } from '../field.ts';
import { readSteps, type JobSteps } from '../workflow/steps.ts';
import { onlyJob, readJobs, type RunJobs } from './jobs.ts';

/** Returns the body GitHub's API sends for a path, and throws unless the request succeeded. */
export type Get = (path: string) => Promise<string>;

/** How long the test job took in earlier runs where it passed. */
export type Earlier = { status: 'unreadable'; reason: string } | { status: 'read'; seconds: number[] };

export interface LoadedRun {
  run: RunJobs;
  steps: JobSteps;
  earlier: Earlier;
}

export async function loadRun(get: Get, repo: string, runId: string, testJob: string): Promise<LoadedRun> {
  const details = get(`/repos/${repo}/actions/runs/${runId}`).then((body): unknown => JSON.parse(body));
  // Loaded apart, so that a missing workflow file does not hide a skipped job.
  const [run, steps, earlier] = await Promise.all([
    details.then((run) => allJobs(get, repo, run)).catch(unreadable),
    details.then((run) => get(workflowPath(repo, run))).then((workflow) => readSteps(workflow, testJob)).catch(unreadable),
    details.then((run) => earlierRuns(get, repo, run, testJob)).catch(unreadable),
  ]);
  return { run, steps, earlier };
}

async function earlierRuns(get: Get, repo: string, run: unknown, testJob: string): Promise<Earlier> {
  const query = `status=success&per_page=10&created=${encodeURIComponent(`<${String(field(run, 'created_at'))}`)}`;
  const response: unknown = JSON.parse(await get(`/repos/${repo}/actions/workflows/${String(field(run, 'workflow_id'))}/runs?${query}`));
  const runs = field(response, 'workflow_runs');
  if (!Array.isArray(runs)) return { status: 'unreadable', reason: 'not a list of runs' };

  const jobs = await Promise.all(runs.map(async (earlier: unknown) => onlyJob(await allJobs(get, repo, earlier), testJob)));
  const seconds = jobs.map((job) => (job?.conclusion === 'success' ? job.seconds : undefined));
  return { status: 'read', seconds: seconds.filter((time) => time !== undefined) };
}

function unreadable(error: unknown) {
  return { status: 'unreadable' as const, reason: String(error) };
}

function workflowPath(repo: string, run: unknown): string {
  // The author of a workflow picks its file name, which may hold a `?` or `#`.
  const file = String(field(run, 'path')).split('/').map(encodeURIComponent).join('/');
  return `/repos/${repo}/contents/${file}?ref=${encodeURIComponent(String(field(run, 'head_sha')))}`;
}

async function allJobs(get: Get, repo: string, run: unknown): Promise<RunJobs> {
  const path = `/repos/${repo}/actions/runs/${String(field(run, 'id'))}/attempts/${String(field(run, 'run_attempt'))}/jobs`;
  const jobs: unknown[] = [];
  for (let page = 1; ; page += 1) {
    const response: unknown = JSON.parse(await get(`${path}?per_page=100&page=${String(page)}`));
    const batch = field(response, 'jobs');
    if (!Array.isArray(batch)) return readJobs(response);
    jobs.push(...(batch as unknown[]));
    const total = field(response, 'total_count');
    if (batch.length === 0 || jobs.length === total) return readJobs({ total_count: total, jobs });
  }
}
