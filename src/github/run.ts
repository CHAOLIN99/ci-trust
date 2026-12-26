import { field } from '../field.ts';
import { readSteps, type JobSteps } from '../workflow/steps.ts';
import { readJobs, type RunJobs } from './jobs.ts';

/** Returns the body GitHub's API sends for a path, and throws unless the request succeeded. */
export type Get = (path: string) => Promise<string>;

export async function loadRun(get: Get, repo: string, runId: string, testJob: string): Promise<{ run: RunJobs; steps: JobSteps }> {
  const runPath = `/repos/${repo}/actions/runs/${runId}`;
  const details = get(runPath).then((body): unknown => JSON.parse(body));
  // Loaded apart, so that a missing workflow file does not hide a skipped job.
  const [run, steps] = await Promise.all([
    details.then((run) => allJobs(get, `${runPath}/attempts/${String(field(run, 'run_attempt'))}/jobs`)).then(readJobs).catch(unreadable),
    details.then((run) => get(workflowPath(repo, run))).then((workflow) => readSteps(workflow, testJob)).catch(unreadable),
  ]);
  return { run, steps };
}

function unreadable(error: unknown) {
  return { status: 'unreadable' as const, reason: String(error) };
}

function workflowPath(repo: string, run: unknown): string {
  // The author of a workflow picks its file name, which may hold a `?` or `#`.
  const file = String(field(run, 'path')).split('/').map(encodeURIComponent).join('/');
  return `/repos/${repo}/contents/${file}?ref=${encodeURIComponent(String(field(run, 'head_sha')))}`;
}

async function allJobs(get: Get, path: string): Promise<unknown> {
  const jobs: unknown[] = [];
  for (let page = 1; ; page += 1) {
    const response: unknown = JSON.parse(await get(`${path}?per_page=100&page=${String(page)}`));
    const batch = field(response, 'jobs');
    if (!Array.isArray(batch)) return response;
    jobs.push(...(batch as unknown[]));
    const total = field(response, 'total_count');
    if (batch.length === 0 || jobs.length === total) return { total_count: total, jobs };
  }
}
