import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { SyntaxValidator } from 'fast-xml-validator';
import { field } from '../field.ts';

export type Report =
  | { status: 'missing' }
  | { status: 'unreadable'; reason: string }
  | {
      status: 'read';
      total: number;
      executed: number;
      failed: number;
      /** When each suite with tests of its own ran, in milliseconds. NaN when the report does not say. */
      times?: number[];
      /** Of the whole file. */
      sha256?: string;
    };

// Expanding entities can hit the parser's size limit on a long failure message, and no text is read here.
const parser = new XMLParser({ processEntities: false, ignoreAttributes: false });

export function readReport(path: string): Report {
  try {
    const file = readFileSync(path);
    const report = parseJUnit(file.toString('utf8'));
    return report.status === 'read' ? { ...report, sha256: createHash('sha256').update(file).digest('hex') } : report;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { status: 'missing' };
    return { status: 'unreadable', reason: String(error) };
  }
}

export function parseJUnit(xml: string): Report {
  let document: unknown;
  try {
    // The parser accepts a file cut off halfway and would count only the tests before the cut.
    SyntaxValidator.validate(xml);
    document = parser.parse(xml);
  } catch (error) {
    return { status: 'unreadable', reason: String(error) };
  }
  if (suites(document).length === 0) {
    return { status: 'unreadable', reason: 'not a JUnit report: no <testsuites> or <testsuite> root' };
  }

  return { status: 'read', ...countTests(document) };
}

function countTests(node: unknown): { total: number; executed: number; failed: number; times: number[] } {
  const cases = children(node, 'testcase');
  const skipped = cases.filter((testCase) => children(testCase, 'skipped').length > 0).length;
  // jest-junit writes a todo test like one that ran, and only leaves it out of the suite's own total.
  // So that total may lower the count, but never raise it.
  const claimed = Number(children(node, '@_tests')[0] ?? Infinity);
  const limit = Number.isNaN(claimed) ? cases.length : Math.min(cases.length, claimed);

  let total = cases.length;
  let executed = Math.max(0, limit - skipped);
  let failed = cases.filter((testCase) => children(testCase, 'failure').length + children(testCase, 'error').length > 0).length;
  const times = cases.length > 0 ? [readTime(children(node, '@_timestamp')[0])] : [];
  for (const suite of suites(node)) {
    const nested = countTests(suite);
    total += nested.total;
    executed += nested.executed;
    failed += nested.failed;
    times.push(...nested.times);
  }
  return { total, executed, failed, times };
}

// jest-junit writes UTC without saying so, and some pytest versions write local time, which is UTC on GitHub's runners.
// On a runner in another time zone the time is hours off, and the report is not trusted.
function readTime(value: unknown): number {
  const [text, zone] = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d+)?(Z|[+-]\d\d:\d\d)?$/.exec(String(value)) ?? [];
  return Date.parse(`${String(text)}${zone === undefined ? 'Z' : ''}`);
}

function suites(node: unknown): unknown[] {
  return [...children(node, 'testsuites'), ...children(node, 'testsuite')];
}

// The parser gives a repeated element as an array, a single one as itself, and one without children or attributes as text.
function children(node: unknown, name: string): unknown[] {
  const value = field(node, name);
  if (value === undefined) return [];
  return Array.isArray(value) ? value : [value];
}
