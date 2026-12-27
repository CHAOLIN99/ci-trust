import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readReport, type Report } from '../../src/report/junit.ts';
import { hiddenFailure, unprovenCommands } from '../../src/rules/hidden-failure.ts';
import { readSteps, type JobSteps, type Step } from '../../src/workflow/steps.ts';

const noSteps: JobSteps = { status: 'read', steps: [] };
const missing: Report = { status: 'missing' };
const twoFailed: Report = { status: 'read', total: 20, executed: 19, failed: 2 };

const step = (run: string, continueOnError = false): JobSteps => ({ status: 'read', steps: [{ name: 'Test', run, continueOnError }] });
const fires = (job: JobSteps) => hiddenFailure('success', job, missing) !== undefined;

function onFixture(name: string) {
  const folder = `tests/fixtures/${name}`;
  return hiddenFailure('success', readSteps(readFileSync(`${folder}/workflow.yml`, 'utf8'), 'test'), readReport(`${folder}/junit.xml`));
}

test('fires on the fixture, with both reasons', () => {
  expect(onFixture('r2-hidden-failure')).toEqual({
    rule: 'R2',
    evidence: 'test step "Test" can hide failures with "continue-on-error: true"; the test job passed but 2 of 20 tests in its report failed',
  });
});

test.each([
  'healthy-pytest',
  'healthy-vitest',
  'healthy-jest',
  'r1-skipped-job',
  'r3-fewer-tests',
  'r4-too-fast',
  'r5-nothing-ran',
  'r6-no-report',
])('%s: R2 does not fire', (fixture) => {
  expect(onFixture(fixture)).toBeUndefined();
});

test('failed tests count even when the workflow file cannot be read', () => {
  expect(hiddenFailure('success', { status: 'unreadable', reason: '' }, twoFailed)?.rule).toBe('R2');
});

test('an unreadable workflow alone is not a finding', () => {
  expect(hiddenFailure('success', { status: 'unreadable', reason: '' }, missing)).toBeUndefined();
});

test('failed tests in a job that failed are not hidden', () => {
  expect(hiddenFailure('failure', noSteps, twoFailed)).toBeUndefined();
});

test('a step name with a line break stays on one line', () => {
  const job: JobSteps = { status: 'read', steps: [{ name: 'a\nb', run: 'pytest || true', continueOnError: false }] };
  expect(hiddenFailure('success', job, missing)?.evidence).toBe(String.raw`test step "a\nb" can hide failures with "|| true"`);
});

test.each([
  'pytest',
  'python -m pytest -q',
  'python3 -m pytest',
  'coverage run -m pytest',
  'uv run --frozen pytest',
  'poetry run pytest',
  'pipenv run pytest',
  'hatch run pytest',
  'time pytest',
  'CI=1 npx vitest run',
  './node_modules/.bin/jest',
  'npx  jest',
  'npx jest@29',
  "npx 'vitest' run",
  '.venv/bin/python -m pytest',
  'python3.12 -m pytest',
  'pdm run pytest',
  'rye run pytest',
  'uvx pytest',
  'pipx run pytest',
  'pnpm dlx vitest',
  'env CI=1 pytest',
  'CI="a b" pytest',
  '"./node_modules/.bin/jest"',
  'npx cross-env CI=1 jest',
  'sudo pytest',
  'xvfb-run -a pytest',
  'timeout 600 pytest',
  'yarn workspace web test',
  'npm run-script test',
  '! pytest',
  'bunx vitest',
  'pnpm exec vitest',
  'npm t',
  'bun test',
  'npm te\\\nst',
  'npm run test:unit',
  'pnpm --filter web test',
  'cd web && yarn test',
  'npm ci\nnpm test',
])('continue-on-error hides a failure of: %s', (run) => {
  expect(fires(step(run, true))).toBe(true);
  expect(fires(step(run))).toBe(false);
});

test.each(['pip install pytest', 'echo pytest', '"my tool" pytest', 'python -c "import pytest"', "python -c 'import pytest'", 'python-build pytest', './env=ci pytest', 'uv run', '# npm ci && pytest', 'pnpm exec eslint src test', 'test -f junit.xml', './ci.sh', 'npm run testing', 'npm run latest', 'pytest-watch'])(
  'not a test command: %s',
  (run) => {
    expect(fires(step(run, true))).toBe(false);
    expect(fires(step(`${run} || true`))).toBe(false);
  },
);

test.each([
  'pytest || true',
  'pytest||true',
  'pytest || true # flaky',
  'pytest 2>&1 | tee log.txt || true',
  '(cd web && npm test) || true',
  'npm test \\\n  || true',
  'npm test || true\necho done',
  'npm test || true; echo done',
  'if [ -d tests ]; then pytest || true; else npm test; fi',
  'if [ -d tests ]; then ls; else pytest || true; fi',
  'for d in a b; do pytest $d || true; done',
  '{ npm test || true; }',
  'out=$(pytest || true)',
  'npm test && codecov || true',
  '(cd web && (npm ci || true) && npm test) || true',
  'npm test -- ${{ matrix.args }} || true',
])('|| true hides a failure of: %s', (run) => {
  expect(fires(step(run))).toBe(true);
});

test.each(['npm test && (codecov || true)', 'npm test && { codecov || true; }', 'npm test && (codecov -t ${TOKEN} || true)', 'npm test && (codecov $(cat x) || true)', 'npm test; codecov || true', 'codecov || true\nnpm test', 'codecov || true && npm test', 'pytest # || true', 'pytest || truehandler'])(
  '|| true does not hide the tests in: %s',
  (run) => {
    expect(fires(step(run))).toBe(false);
  },
);

const command = (run: string, continueOnError = false): Step => ({ name: 'Test', run, continueOnError });

test.each([
  'npm test',
  'npm ci && npm test',
  'pytest a\npytest b',
  'cd web; npx vitest run',
  'pytest -k "a and (b)"',
  'if [ -d web ]; then\n  npm test\nfi',
  'npm test # || true',
  'set -e\nnpm test',
])('a failing test command fails the step: %j', (run) => {
  expect(unprovenCommands([command('npm ci'), command(run)])).toEqual([]);
});

test.each([
  'npm test || echo failed',
  'npm test | tee log',
  '(\n  npm test\n) || echo failed',
  'npm test && echo done',
  'npm test && npm test',
  'npm test &',
  '! npm test',
  'if npm test; then echo ok; fi\nnpm test',
  'echo $(npm test)',
  'set +e\nnpm test\necho done',
])('a failing test command could pass: %j', (run) => {
  expect(unprovenCommands([command('npm test'), command(run)])).toEqual(['test step "Test" could pass although its test command failed']);
});

test('continue-on-error: true is left to R2, and an expression is not proven', () => {
  expect(unprovenCommands([command('npm test', true)])).toEqual([]);
  expect(unprovenCommands([{ ...command('npm test'), continueOnError: undefined }])).toHaveLength(1);
});

test('a script that is not a known test command proves nothing', () => {
  expect(unprovenCommands([command('./ci.sh')])).toEqual(['no step runs a known test command, so a failure could go unseen']);
});
