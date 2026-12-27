import type { Earlier } from '../github/run.ts';
import type { Report } from '../report/junit.ts';
import type { Finding } from './finding.ts';
import { usual } from './usual.ts';

const MIN_SHARE = 0.7;

export function fewerTests(report: Report, earlier: Earlier): Finding | undefined {
  if (report.status !== 'read' || earlier.status !== 'read') return undefined;
  const count = usual(earlier.counts);
  if (count === undefined || report.executed >= count * MIN_SHARE) return undefined;
  const runs = `the median of ${String(earlier.counts.length)} earlier runs`;
  return { rule: 'R3', evidence: `${String(report.executed)} tests were executed, more than 30% below ${String(count)}, ${runs}` };
}
