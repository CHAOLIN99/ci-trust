import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readReport } from '../src/report/junit.ts';
import type { ReadZip } from './reports.ts';

const LARGEST = 200_000_000;
/** For one half, so that both stay under the 200 MB the owner approved. */
const DOWNLOADS = 100_000_000;

/** Keeps nothing on disk: the files belong to other projects, and only the counts are needed. */
export function zipReader(token: string): ReadZip {
  let downloaded = 0;
  return async (path, file) => {
    const response = await fetch(`https://api.github.com${path}`, { headers: { Authorization: `Bearer ${token}` }, signal: AbortSignal.timeout(60_000) });
    if (!response.ok) throw new Error(`GitHub answered ${String(response.status)} for ${path}`);
    const body = Buffer.from(await response.arrayBuffer());
    downloaded += body.length;
    if (downloaded > DOWNLOADS) throw new Error(`more than ${String(DOWNLOADS)} bytes of reports`);
    const folder = mkdtempSync(join(tmpdir(), 'ci-trust-'));
    try {
      const zip = join(folder, 'upload.zip');
      writeFileSync(zip, body);
      const report = join(folder, 'report.xml');
      const names = execFileSync('unzip', ['-Z1', zip], { encoding: 'utf8', maxBuffer: LARGEST }).split('\n');
      // Written to one fixed path, because a name in the zip could point outside the folder.
      if (names.includes(file)) writeFileSync(report, execFileSync('unzip', ['-p', zip, file], { maxBuffer: LARGEST }));
      return readReport(report);
    } finally {
      rmSync(folder, { recursive: true });
    }
  };
}
