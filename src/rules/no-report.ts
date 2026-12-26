import type { Report } from '../report/junit.ts';
import type { Finding } from './finding.ts';

export function noReport(jobConclusion: string, report: Report): Finding | undefined {
  if (jobConclusion !== 'success' || report.status === 'read') return undefined;
  const problem = report.status === 'missing' ? 'is missing' : `cannot be read (${report.reason})`;
  return { rule: 'R6', evidence: `the test job passed but its report ${problem}` };
}
