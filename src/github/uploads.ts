import { field } from '../field.ts';

/** The files a run uploaded; GitHub gives the SHA-256 of a file as `sha256:<hex>`. */
export type Uploads = { status: 'unreadable'; reason: string } | { status: 'read'; files: { digest: unknown; time: number }[] };

/** Takes GitHub's "list workflow run artifacts" response, already parsed. */
export function readUploads(response: unknown): Uploads {
  const artifacts = field(response, 'artifacts');
  if (!Array.isArray(artifacts)) return { status: 'unreadable', reason: 'not a list of artifacts' };
  const total = field(response, 'total_count');
  if (total !== artifacts.length) {
    return { status: 'unreadable', reason: `the response has ${String(artifacts.length)} of ${String(total)} artifacts` };
  }
  const files = artifacts.map((file) => ({ digest: field(file, 'digest'), time: Date.parse(String(field(file, 'created_at'))) }));
  return { status: 'read', files };
}
