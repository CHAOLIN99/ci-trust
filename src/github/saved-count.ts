import { createHash } from 'node:crypto';
import { field } from '../field.ts';

/**
 * The number of executed tests that a run saved in an artifact's name, so that nothing has to be downloaded.
 * Takes GitHub's "list workflow run artifacts" response, already parsed.
 */
export function savedCount(response: unknown, testJob: string): number | undefined {
  const artifacts = field(response, 'artifacts');
  if (!Array.isArray(artifacts) || field(response, 'total_count') !== artifacts.length) return undefined;
  const job = createHash('sha256').update(testJob).digest('hex').slice(0, 8);
  // A run in which no test ran has nothing to compare with.
  const name = new RegExp(`^ci-trust-${job}-([1-9]\\d*)$`);
  const counts = artifacts.flatMap((artifact) => name.exec(String(field(artifact, 'name')))?.[1] ?? []);
  // Several jobs can share a name, and then nothing tells which count is meant.
  return counts.length === 1 ? Number(counts[0]) : undefined;
}
