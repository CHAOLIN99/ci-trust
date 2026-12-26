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
`;
  expect(readSteps(workflow, 'test')).toEqual({
    status: 'read',
    steps: [
      { name: 'npm ci', run: 'npm ci', continueOnError: false },
      { name: 'Test', run: 'npm test', continueOnError: true },
      { name: 'npm run e2e', run: 'npm run e2e', continueOnError: false },
    ],
  });
});

test.each([
  ['broken YAML', 'jobs: [', /YAMLParseError/],
  ['an empty file', '', /no job "test" with steps/],
  ['a job that is not in the file', 'jobs: { lint: { steps: [] } }', /no job "test" with steps/],
  ['a job that calls another workflow', 'jobs: { test: { uses: ./.github/workflows/t.yml } }', /no job "test" with steps/],
])('%s is unreadable', (_, workflow, reason) => {
  expect(readSteps(workflow, 'test')).toEqual({ status: 'unreadable', reason: expect.stringMatching(reason) as string });
});

test('a YAML warning is not printed, because it quotes the file', () => {
  const warn = vi.spyOn(process, 'emitWarning').mockImplementation(() => undefined);
  expect(readSteps('jobs: { test: { steps: [] } }\n::error::owned: !!foo x', 'test').status).toBe('read');
  expect(warn).not.toHaveBeenCalled();
  warn.mockRestore();
});
