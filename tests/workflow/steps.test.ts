import { expect, test, vi } from 'vitest';
import { readSteps } from '../../src/workflow/steps.ts';

test('returns the run steps of the named job', () => {
  const workflow = `
jobs:
  lint: { steps: [{ run: eslint . }] }
  test:
    steps:
      - uses: actions/checkout@v6
      - run: npm ci
      - { name: Test, run: npm test, continue-on-error: true }
      - { name: 3, run: npm run e2e, continue-on-error: "\${{ matrix.experimental }}" }
      - { run: npm run lint, continue-on-error: false, if: false }
`;
  expect(readSteps(workflow, 'test')).toEqual({
    status: 'read',
    steps: [
      { name: 'npm ci', run: 'npm ci', continueOnError: false, conditional: false },
      { name: 'Test', run: 'npm test', continueOnError: true, conditional: false },
      { name: 'npm run e2e', run: 'npm run e2e', continueOnError: undefined, conditional: false },
      { name: 'npm run lint', run: 'npm run lint', continueOnError: false, conditional: true },
    ],
  });
});

test.each([
  ['broken YAML', 'jobs: [', /YAMLParseError/],
  ['an empty file', '', /not exactly one job "test" with steps/],
  ['a job that is not in the file', 'jobs: { lint: { steps: [] } }', /not exactly one job "test" with steps/],
  ['a job that calls another workflow', 'jobs: { test: { uses: ./.github/workflows/t.yml } }', /not exactly one job "test" with steps/],
])('%s is unreadable', (_, workflow, reason) => {
  expect(readSteps(workflow, 'test')).toEqual({ status: 'unreadable', reason: expect.stringMatching(reason) as string });
});

test('a YAML warning is not printed, because it quotes the file', () => {
  const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  expect(readSteps('jobs: { test: { steps: [] } }\n::error::owned: !!foo x', 'test').status).toBe('read');
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});

test.each([
  ['Unit tests', 'jobs: { unit: { name: Unit tests, steps: [] } }', 'read'],
  ['test (3.12)', 'jobs: { test: { strategy: { matrix: { py: [3.12] } }, steps: [] } }', 'read'],
  ['test (3.12)', 'jobs: { test: { steps: [] } }', 'unreadable'],
  ['test (3.12)', 'jobs: { a: { name: "test (${{ matrix.py }})", steps: [] }, test: { strategy: { matrix: {} }, steps: [] } }', 'unreadable'],
  ['unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, unit: { steps: [] } }', 'unreadable'],
  ['unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] } }', 'read'],
  ['test 3 on linux', 'jobs: { a: { name: "test ${{ matrix.n }} on linux", steps: [] }, b: { name: "test ${{ matrix.n }} on mac", steps: [] } }', 'read'],
  ['test 3 on linux', 'jobs: { a: { name: "test ${{ matrix.n }} on linux", steps: [] }, b: { name: "test ${{ matrix.n }}", steps: [] } }', 'unreadable'],
  ['test 3 (x)', 'jobs: { a: { name: "test ${{ inputs.n }} (x)", steps: [] }, b: { name: test 3, strategy: { matrix: {} }, steps: [] } }', 'unreadable'],
  ['test (3.12)', 'jobs: { a: { name: "test ${{ matrix.n }}", steps: [] }, test: { strategy: "${{ fromJSON(needs.a.outputs.b) }}", steps: [] } }', 'unreadable'],
  ['test (a long value...', 'jobs: { test: { strategy: { matrix: {} }, steps: [] } }', 'read'],
  ['test (a long value...', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, b: { name: "test (${{ matrix.n }}) on linux", steps: [] } }', 'unreadable'],
  ['unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, unit: { name: "", steps: [] } }', 'unreadable'],
  ['call / unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, call: { uses: ./t.yml } }', 'unreadable'],
  ['call (3) / unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, call: { strategy: { matrix: {} }, uses: ./t.yml } }', 'unreadable'],
  ['call / unit', 'jobs: { a: { name: "${{ matrix.n }}", steps: [] }, call: { steps: [] } }', 'read'],
  ['test (3.12)', 'jobs: { lint: { strategy: { matrix: {} }, steps: [] } }', 'unreadable'],
  ['unit', 'jobs: { a: { name: 3, steps: [] }, unit: { steps: [] } }', 'unreadable'],
  ['unit', 'jobs: { a: { name: "lint ${{ matrix.n }}", steps: [] }, unit: { steps: [] } }', 'read'],
  ['unit', 'jobs: { unit: { name: Unit tests, steps: [] } }', 'unreadable'],
  ['tests', 'jobs: { test: { steps: [] } }', 'unreadable'],
  ['test', 'jobs: { test: { steps: [] }, unit: { name: test, steps: [] } }', 'unreadable'],
])('finds the job GitHub shows as "%s"', (jobName, workflow, status) => {
  expect(readSteps(workflow, jobName).status).toBe(status);
});
