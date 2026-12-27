import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { XMLParser } from 'fast-xml-parser';
import { SyntaxValidator } from 'fast-xml-validator';
import { field } from '../field.ts';

export type Report =
  | { status: 'missing' }
  | { status: 'unreadable'; reason: string }
  | { status: 'read'; total: number; executed: number; failed: number; /** Of the whole file. */ sha256?: string };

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

function countTests(node: unknown): { total: number; executed: number; failed: number } {
  const cases = children(node, 'testcase');
  const skipped = cases.filter((testCase) => children(testCase, 'skipped').length > 0).length;
  // jest-junit writes a todo test like one that ran, and only leaves it out of the suite's own total.
  // So that total may lower the count, but never raise it.
  const claimed = Number(children(node, '@_tests')[0] ?? Infinity);
  const limit = Number.isNaN(claimed) ? cases.length : Math.min(cases.length, claimed);

  let total = cases.length;
  let executed = Math.max(0, limit - skipped);
  let failed = cases.filter((testCase) => children(testCase, 'failure').length + children(testCase, 'error').length > 0).length;
  for (const suite of suites(node)) {
    const nested = countTests(suite);
    total += nested.total;
    executed += nested.executed;
    failed += nested.failed;
  }
  return { total, executed, failed };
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
