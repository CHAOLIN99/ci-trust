import { createHash } from 'node:crypto';
import { field } from '../field.ts';

/** The files a run uploaded; GitHub gives the SHA-256 of a file as `sha256:<hex>`. */
export type Uploads =
  | { status: 'unreadable'; reason: string }
  | { status: 'read'; files: { name: string; digest: unknown; time: number }[] };

/** Takes GitHub's "list workflow run artifacts" response, already parsed. */
export function readUploads(response: unknown): Uploads {
  const artifacts = field(response, 'artifacts');
  if (!Array.isArray(artifacts)) return { status: 'unreadable', reason: 'not a list of artifacts' };
  const total = field(response, 'total_count');
  if (total !== artifacts.length) {
    return { status: 'unreadable', reason: `the response has ${String(artifacts.length)} of ${String(total)} artifacts` };
  }
  const files = artifacts.map((file) => ({
    name: String(field(file, 'name')),
    digest: field(file, 'digest'),
    time: Date.parse(String(field(file, 'created_at'))),
  }));
  return { status: 'read', files };
}

/** The name of the upload that saves how many tests the job executed. Another baseline gives another name, and so a new history. */
export function countName(testJob: string, baseline: string, count: number | string): string {
  const key = baseline === '' ? testJob : `${testJob}\0${baseline}`;
  return `ci-trust-${createHash('sha256').update(key).digest('hex').slice(0, 8)}-${String(count)}`;
}

/** The number of executed tests that a run saved in an upload's name, so that nothing has to be downloaded. */
export function savedCount(uploads: Uploads, testJob: string, baseline: string): number | undefined {
  if (uploads.status !== 'read') return undefined;
  // A run in which no test ran has nothing to compare with.
  const pattern = new RegExp(`^${countName(testJob, baseline, '([1-9]\\d*)')}$`);
  const counts = uploads.files.flatMap(({ name }) => pattern.exec(name)?.[1] ?? []);
  // Several jobs can share a name, and then nothing tells which count is meant.
  return counts.length === 1 ? Number(counts[0]) : undefined;
}
