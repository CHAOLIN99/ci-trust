import { field } from '../src/field.ts';
import { jobsNamed } from '../src/github/jobs.ts';
import { loadRun, type Earlier, type Get } from '../src/github/run.ts';
import { countName } from '../src/github/uploads.ts';
import type { Report } from '../src/report/junit.ts';
import { fewerTests } from '../src/rules/fewer-tests.ts';
import type { Finding } from '../src/rules/finding.ts';
import { hiddenFailure } from '../src/rules/hidden-failure.ts';
import { noReport } from '../src/rules/no-report.ts';
import { nothingRan } from '../src/rules/nothing-ran.ts';
import { usual } from '../src/rules/usual.ts';
import { newestRuns, reader, runLink } from './measure.ts';
import type { ReportTarget } from './targets.ts';

/** Downloads a zip from GitHub's API and reads one file in it as a JUnit report. */
export type ReadZip = (path: string, file: string) => Promise<Report>;

export interface ReportRow {
  url: string;
  event: string;
  /** Undefined without a test job. When several have its name, one that did not pass decides, as in the Action. */
  conclusion: string | null | undefined;
  /** `expired` when GitHub has deleted the upload, which says nothing about the run. */
  report: Report['status'] | 'expired';
  total?: number;
  executed?: number;
  failed?: number;
  /** How many earlier runs R3 could compare with, and their median, so that other limits can be tried. */
  history: number;
  usual: number | undefined;
  findings: Finding[];
}

/** Runs the rules that need a test report on the newest green runs of one repo. */
export async function measureReports({ repo, workflow, job, artifact, file }: ReportTarget, get: Get, readZip: ReadZip): Promise<ReportRow[]> {
  const reports = new Map<string, Report | 'expired'>();
  // The repos do not save a count the way the Action does, so each run's list of uploads gets the one from its report.
  const { read, failures } = reader(get, async (path) => {
    const run = /\/runs\/(\d+)\//.exec(path)?.[1] ?? '';
    const list: unknown = JSON.parse(await get(`/repos/${repo}/actions/runs/${run}/artifacts?per_page=100&name=${encodeURIComponent(artifact)}`));
    const uploads = field(list, 'artifacts');
    if (!Array.isArray(uploads) || uploads.length !== field(list, 'total_count')) throw new Error(`incomplete answer for ${path}`);
    // A rerun can upload the same name again.
    const upload = uploads.toSorted((a, b) => Number(field(b, 'id')) - Number(field(a, 'id')))[0] as unknown;
    const report = await readUpload(upload, (id) => readZip(`/repos/${repo}/actions/artifacts/${id}/zip`, file));
    reports.set(run, report);
    // The Action saves no count when a rule fired.
    const counted = report !== 'expired' && report.status === 'read' && report.failed === 0;
    return JSON.stringify({ total_count: 1, artifacts: [{ name: counted ? countName(job, '', report.executed) : 'none' }] });
  });

  const rows: ReportRow[] = [];
  for (const listed of await newestRuns(get, repo, workflow)) {
    const id = String(field(listed, 'id'));
    const { run, earlier } = await loadRun(read, repo, id, job, '');
    const report = reports.get(id);
    if (failures.length > 0 || run.status !== 'read' || earlier.status !== 'read' || report === undefined) {
      throw new Error(`${repo}: ${String(field(listed, 'html_url'))} was not read in full: ${failures.join('; ')}`);
    }

    const testJobs = jobsNamed(run, job);
    const conclusion = (testJobs.find((testJob) => testJob.conclusion !== 'success') ?? testJobs[0])?.conclusion;
    rows.push({
      url: runLink(listed),
      event: String(field(listed, 'event')),
      conclusion,
      history: earlier.counts.length,
      usual: usual(earlier.counts),
      ...(report === 'expired' ? { report, findings: [] } : judge(report, conclusion ?? '', earlier)),
    });
  }
  return rows;
}

function judge(report: Report, conclusion: string, earlier: Earlier): Pick<ReportRow, 'report' | 'total' | 'executed' | 'failed' | 'findings'> {
  return {
    report: report.status,
    ...(report.status === 'read' && { total: report.total, executed: report.executed, failed: report.failed }),
    findings: [
      // Without steps, only its part that reads the report can fire.
      hiddenFailure(conclusion, { status: 'read', steps: [] }, report),
      fewerTests(report, earlier),
      nothingRan(report),
      noReport(conclusion, report),
    ].filter((finding) => finding !== undefined),
  };
}

function readUpload(upload: unknown, download: (id: string) => Promise<Report>): Promise<Report | 'expired'> {
  if (upload === undefined) return Promise.resolve({ status: 'missing' });
  return field(upload, 'expired') === true ? Promise.resolve('expired') : download(String(field(upload, 'id')));
}
