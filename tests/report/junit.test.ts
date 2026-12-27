import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import { parseJUnit, readReport } from '../../src/report/junit.ts';

const fixture = (name: string) => `tests/fixtures/${name}/junit.xml`;

test.each([
  ['healthy-pytest', 20, 19, 0],
  ['healthy-vitest', 20, 19, 0],
  ['healthy-jest', 20, 19, 0],
  ['r2-hidden-failure', 20, 19, 2],
  ['r3-fewer-tests', 8, 8, 0],
  ['r5-nothing-ran', 20, 0, 0],
])('%s: %i tests, %i executed, %i failed', (name, total, executed, failed) => {
  expect(readReport(fixture(name))).toEqual({ status: 'read', total, executed, failed, times: [Date.parse('2026-12-10T10:00:20Z')], sha256: expect.any(String) as string });
});

test('the SHA-256 is of the bytes in the file, also when they are not valid UTF-8', () => {
  const folder = mkdtempSync(join(tmpdir(), 'ci-trust-'));
  const path = join(folder, 'junit.xml');
  writeFileSync(path, Buffer.from('<testsuite><testcase name="\xff"/></testsuite>', 'latin1'));
  const report = readReport(path);
  rmSync(folder, { recursive: true });
  expect(report).toMatchObject({ sha256: 'c189eafbf04d333dc6c3ca78f42b38505bc22ec73c75ad6247bff5fa9170d629' });
});

test('a report that does not exist is missing', () => {
  expect(readReport(fixture('r6-no-report'))).toEqual({ status: 'missing' });
});

test('a path that is not a file is unreadable, not missing', () => {
  expect(readReport('tests/fixtures')).toMatchObject({ status: 'unreadable', reason: expect.stringContaining('EISDIR') as string });
});

test.each([
  ['an empty file', '', /Start tag expected/],
  ['a file cut off halfway', '<testsuite><testcase name="a"/>', /Unclosed tag/],
  ['nesting past the parser limit', '<testsuite>'.repeat(500) + '</testsuite>'.repeat(500), /nested/],
  ['XML that is not JUnit', '<html><testcase/></html>', /not a JUnit report/],
])('%s is unreadable', (_, xml, reason) => {
  expect(parseJUnit(xml)).toEqual({ status: 'unreadable', reason: expect.stringMatching(reason) as string });
});

test.each([
  ['an empty suite', '<testsuites/>', 0, 0],
  ['totals that do not match the elements', '<testsuite tests="50"><testcase/></testsuite>', 1, 1],
  [
    'Jest todo tests, as jest-junit writes them',
    '<testsuites tests="0"><testsuite tests="0" skipped="0"><testcase name="a" time="0"></testcase><testcase name="b" time="0"></testcase></testsuite></testsuites>',
    2,
    0,
  ],
  ['a skipped, a todo and a passed Jest test', '<testsuite tests="2"><testcase><skipped/></testcase><testcase/><testcase/></testsuite>', 3, 1],
  ['more skipped tests than the total claims', '<testsuites><testsuite tests="0"><testcase><skipped/></testcase></testsuite><testsuite><testcase/></testsuite></testsuites>', 2, 1],
  ['a total that is not a number', '<testsuite tests="many"><testcase/></testsuite>', 1, 1],
  ['nested suites', '<testsuites><testsuite><testsuite><testcase/></testsuite><testcase/></testsuite></testsuites>', 2, 2],
  ['a skipped test that also failed', '<testsuite><testcase><failure/><skipped/></testcase></testsuite>', 1, 0],
  [
    'a failure message full of entities',
    `<!DOCTYPE a [<!ENTITY b "${'x'.repeat(500)}">]><testsuite><testcase><failure>${'&b;'.repeat(5000)}</failure></testcase></testsuite>`,
    1,
    1,
  ],
  ['tags inside a comment', '<testsuite><!-- <testcase/> --><testcase/></testsuite>', 1, 1],
  ['tags quoted in a failure', '<testsuite><testcase><failure><![CDATA[<testcase/><skipped/>]]></failure></testcase></testsuite>', 1, 1],
])('%s', (_, xml, total, executed) => {
  expect(parseJUnit(xml)).toMatchObject({ status: 'read', total, executed });
});

const at = (timestamp: string) => `<testsuite timestamp="${timestamp}"><testcase/></testsuite>`;
const NOON = Date.parse('2026-12-10T12:00:00Z');
test.each([
  ['UTC', at('2026-12-10T12:00:00Z'), [NOON]],
  ['no time zone, read as UTC', at('2026-12-10T12:00:00'), [NOON]],
  ['an offset and microseconds', at('2026-12-10T14:00:00.500123+02:00'), [NOON + 500]],
  ['a negative offset', at('2026-12-10T07:00:00-05:00'), [NOON]],
  ['only a date', at('2026-12-10'), [NaN]],
  ['text around the time', at('x2026-12-10T12:00:00Z'), [NaN]],
  ['text after the time', at('2026-12-10T12:00:00Zx'), [NaN]],
  ['a month that does not exist', at('2026-13-10T12:00:00Z'), [NaN]],
  ['no time on one suite', `<testsuites>${at('2026-12-10T12:00:00Z')}<testsuite><testcase/></testsuite></testsuites>`, [NOON, NaN]],
  ['a suite that only holds others', `<testsuite>${at('2026-12-10T12:00:00Z')}</testsuite>`, [NOON]],
])('times: %s', (_, xml, times) => {
  expect(parseJUnit(xml)).toMatchObject({ status: 'read', times });
});

test.each([
  ['a failure and an error in nested suites', '<testsuites><testsuite><testcase><failure/></testcase><testsuite><testcase><error/></testcase></testsuite></testsuite></testsuites>', 2],
  ['one test with a failure and an error', '<testsuite><testcase><failure/><error/></testcase></testsuite>', 1],
  ['a skipped test that also failed', '<testsuite><testcase><failure/><skipped/></testcase></testsuite>', 1],
  ['a passed test', '<testsuite failures="1"><testcase/></testsuite>', 0],
])('failed tests: %s', (_, xml, failed) => {
  expect(parseJUnit(xml)).toMatchObject({ status: 'read', failed });
});
