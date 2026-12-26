import type { Report } from '../report/junit.ts';
import type { Finding } from './finding.ts';

export function nothingRan(report: Report): Finding | undefined {
  if (report.status !== 'read' || report.executed > 0) return undefined;
  return { rule: 'R5', evidence: `0 of ${String(report.total)} tests in the report were executed` };
}
