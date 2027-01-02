import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { readReport, type Report } from '../../src/report/junit.ts';
import { hiddenFailure, unprovenCommands } from '../../src/rules/hidden-failure.ts';
import { readSteps, type JobSteps, type Step } from '../../src/workflow/steps.ts';

const noSteps: JobSteps = { status: 'read', steps: [] };
const missing: Report = { status: 'missing' };
const twoFailed: Report = { status: 'read', total: 20, executed: 19, failed: 2 };

const command = (run: string, change: Partial<Step> = {}): Step => ({ name: 'Test', run, continueOnError: false, conditional: false, ...change });
const step = (run: string, change: Partial<Step> = {}): JobSteps => ({ status: 'read', steps: [command(run, change)] });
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
  expect(hiddenFailure('success', step('pytest || true', { name: 'a\nb' }), missing)?.evidence).toBe(String.raw`test step "a\nb" can hide failures with "|| true"`);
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
  expect(fires(step(run, { continueOnError: true }))).toBe(true);
  expect(fires(step(run))).toBe(false);
});

test.each(['pip install pytest', 'echo pytest', '"my tool" pytest', 'python -c "import pytest"', "python -c 'import pytest'", 'python-build pytest', './env=ci pytest', 'uv run', '# npm ci && pytest', 'pnpm exec eslint src test', 'test -f junit.xml', './ci.sh', 'npm run testing', 'npm run latest', 'pytest-watch'])(
  'not a test command: %s',
  (run) => {
    expect(fires(step(run, { continueOnError: true }))).toBe(false);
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

test.each([
  'npm test',
  'npm ci && npm test',
  'npm test && echo done',
  'cd web; npx vitest run',
  'if [ -d web ]; then\n  cd web\nfi\nnpm test\n',
  'pytest -k "a and (b)" 2>&1',
  '[ -d web ] || exit 1\nnpm test',
  'echo "a;pytest"; npm test\n  ',
  'npm test; # || true',
  'npm test -- -t "a\n  b"',
  'server &\nnpm test',
  `grep '"' "it's" a\nnpm test`,
  '[ -d web ] &&\n  npm test',
  "jq '.a |\n  .b' x\nnpm test",
  "# don't wait\necho \"it's \\\"on\\\"\" it\\'s \\\"on\nnpm test",
])('a failing test command fails the step: %j', (run) => {
  expect(unprovenCommands([command('npm ci'), command(run)])).toEqual([]);
});

test.each([
  'npm test || echo failed',
  'npm test | tee log',
  'npm test -- -t "issue #5" || true',
  'echo "issue #5"; npm test || true',
  'npm test -- -t "#smoke" | tee log',
  "npx jest -t '#5' || exit 0",
  'npm test -- -t "a \\" #b" || echo x',
  'npm test &',
  '! npm test',
  'echo $(npm test)',
  'echo `cd web && pytest -q`',
  'npm test\nnpm run build',
  'pytest a\npytest b',
  '[ -f x ] || exit 0\nnpm test',
  'if [ ! -f x ]; then exit; fi\nnpm test',
  'for i in 1 2; do if npm test; then break; fi; done',
  'while true; do  if npm test; then break; fi; done\nnpm test',
  'set  +e\nnpm test\necho done',
  '[ -d web ] && npm test\necho end',
  '  if npm test; then echo ok; fi\nnpm test',
  'if cd web && npm test; then echo ok; fi',
  'for p in a b; do npm test -w $p; done && echo ok',
  '(\n  npm test\n) || echo failed',
  '(\n  npm test\n) &\nwait',
  't() {\n  npm test\n}\nif t; then echo ok; fi',
  'npm test -- -t "not slow and \\\n  not net" || echo "failed"',
  'npm test -- -t "a\n  b" || echo "failed"',
  '[ -n "$DOCS" ] ||\n  npm test',
  '[ -n "$DOCS" ] || # only docs\r\n\r\n  npm test',
  'cat log |\n  npm test',
  '# only docs \\\n[ -n "$DOCS" ] && exit 0\nnpm test',
  // Quotes that do not pair up hide where a command ends.
  "cat << END\ndon't\nEND\n[ -n '$DOCS' ] && exit 0\nnpm test",
  "cat << END\ndon't\nEND\n[ -n $DOCS ] && exit 0\necho it's\nnpm test",
  "cat << END\ndon't\nEND\n[ -n $DOCS ] ||\necho it's\nnpm test",
  'npm test -- -t \\"#1\\" || echo failed',
  "set +e\nnpm test -- 'C:\\'\necho done",
])('a failing test command could pass: %j', (run) => {
  expect(unprovenCommands([command('npm test'), command(run)])).toEqual(['test step "Test" could pass although its test command failed']);
});

test('continue-on-error: true is left to R2, and an expression is not proven', () => {
  expect(unprovenCommands([command('npm test', { continueOnError: true })])).toEqual([]);
  expect(unprovenCommands([command('npm test', { continueOnError: undefined })])).toHaveLength(1);
});

test('a custom script, or a step that may not have run, does not show that the tests ran', () => {
  const reason = 'no step without an "if:" runs a known test command, so a failure could go unseen';
  expect(unprovenCommands([command('./ci.sh')])).toEqual([reason]);
  expect(unprovenCommands([command('./ci.sh\necho "or run:\nnpm test"')])).toEqual([reason]);
  expect(unprovenCommands([command('npm test', { conditional: true }), command('./ci.sh')])).toEqual([reason]);
  expect(unprovenCommands([command('npm test', { conditional: true }), command('npm test')])).toEqual([]);
});

test.each([
  ['make ci', 'make ci'],
  ['make ci', 'npm ci && CI=1 make  ci -j2'],
  [' make  ci ', 'make ci'],
  ['tox', 'uv run tox run -e py'],
  ['uvx --with tox-uv tox', 'CI=1 uvx --with tox-uv tox run'],
  ['timeout 600 make ci', 'timeout 600 make ci'],
  ['scripts/test', '"scripts/test"'],
  ['sudo -E make ci', 'sudo -E make ci'],
])('with the test command %j, %j counts', (testCommand, run) => {
  expect(unprovenCommands([command(run)], testCommand)).toEqual([]);
  expect(hiddenFailure('success', step(`${run} || true`), missing, testCommand)?.rule).toBe('R2');
  expect(hiddenFailure('success', step(run, { continueOnError: true }), missing, testCommand)?.rule).toBe('R2');
});

test.each([
  ['make ci', 'make cid'],
  ['make ci', 'make'],
  ['make ci', 'make lint ci'],
  ['make ci', 'echo make ci'],
  ['make ci', 'echo "make ci"'],
  ['tox', 'pip install tox'],
  ['tox', 'uvx --with tox ruff check .'],
  ['make ci', 'sudo -E make ci'],
  ['scripts/test', 'uv run --frozen mypy scripts/test'],
  ['600', 'timeout 600 ls'],
  [' ', 'make ci'],
  [' ', '&& make ci'],
])('with the test command %j, %j does not count', (testCommand, run) => {
  expect(unprovenCommands([command(run)], testCommand)).toHaveLength(1);
  expect(hiddenFailure('success', step(run, { continueOnError: true }), missing, testCommand)).toBeUndefined();
});

test('the test command is held to the same limits, next to the known ones', () => {
  const hidden = 'test step "Test" could pass although its test command failed';
  for (const run of ['make ci | tee log', 'make ci\necho done', 'if make ci; then echo ok; fi\nnpm test']) {
    expect(unprovenCommands([command('npm test'), command(run)], 'make ci'), run).toEqual([hidden]);
  }
  expect(unprovenCommands([command('npm test')], 'make ci')).toEqual([]);
});
