import type { Report } from '../report/junit.ts';
import type { JobSteps, Step } from '../workflow/steps.ts';
import type { Finding } from './finding.ts';

const RUNNER = /(^|\/)(pytest|vitest|jest)(@.+)?$/;
const TEST_SCRIPT = /^(t|test(:.+)?)$/;
const PACKAGE_MANAGERS = new Set(['npm', 'pnpm', 'yarn', 'bun']);
const LAUNCHERS = new Set([
  ...PACKAGE_MANAGERS,
  ...['npx', 'bunx', 'uv', 'uvx', 'poetry', 'pipenv', 'pipx', 'pdm', 'rye', 'hatch', 'coverage'],
  ...['exec', 'dlx', 'run', 'run-script', 'env', 'cross-env', 'sudo', 'time', 'xvfb-run'],
  ...['then', 'else', 'do', '{', '!'],
]);
const PYTHON = /(^|\/)python[\d.]*$/;
const TAKES_VALUE = new Set(['workspace', 'timeout']);

export function hiddenFailure(jobConclusion: string, job: JobSteps, report: Report): Finding | undefined {
  const problems = job.status === 'read' ? job.steps.flatMap(hiddenBy) : [];
  if (jobConclusion === 'success' && report.status === 'read' && report.failed > 0) {
    problems.push(`the test job passed but ${String(report.failed)} of ${String(report.total)} tests in its report failed`);
  }
  return problems.length > 0 ? { rule: 'R2', evidence: problems.join('; ') } : undefined;
}

function hiddenBy(step: Step): string[] {
  const statements = step.run
    .replaceAll(/\\\r?\n/g, '')
    .split('\n')
    .flatMap((line) => line.replace(/(^|\s)#.*/, '').split(';'));
  const setting = [
    ...(step.continueOnError && statements.some(runsTests) ? ['continue-on-error: true'] : []),
    ...(statements.some(endsInTrue) ? ['|| true'] : []),
  ];
  // Quoted as JSON so that a name with a line break stays on one line.
  return setting.map((name) => `test step ${JSON.stringify(step.name)} can hide failures with "${name}"`);
}

function endsInTrue(statement: string): boolean {
  return statement
    .split(/\|\|\s*true\b/)
    .slice(0, -1)
    .some((before) => runsTests(openGroup(before)));
}

// In `npm test && (codecov || true)` only the group is covered, so a failing test still fails the step.
function openGroup(command: string): string {
  const open: number[] = [];
  for (const { 0: bracket, index } of command.matchAll(/[(){}]/g)) {
    if (bracket === '(' || bracket === '{') open.push(index);
    else open.pop();
  }
  return command.slice(open.at(-1) ?? 0);
}

function runsTests(statement: string): boolean {
  return statement.split(/&&|[|()]/).some(isTestCommand);
}

// Looks only at the command position, so `pip install pytest` and `eslint src test` do not count.
function isTestCommand(command: string): boolean {
  let packageManager = false;
  let maybeValue = false;
  // Quoted text with spaces is one argument, as in `python -c "import pytest"`, not a command.
  const unquoted = command.replaceAll(/"[^"]*"|'[^']*'/g, (text) => (/\s/.test(text) ? 'text' : text.slice(1, -1)));
  for (const word of unquoted.trim().split(/\s+/)) {
    if (RUNNER.test(word) || (packageManager && TEST_SCRIPT.test(word))) return true;
    packageManager ||= PACKAGE_MANAGERS.has(word);
    if (!maybeValue && !isPrefix(word)) return false;
    // The word after a flag may be its value, as in `pnpm --filter web test`.
    maybeValue = word.startsWith('-') || TAKES_VALUE.has(word);
  }
  return false;
}

function isPrefix(word: string): boolean {
  return word.startsWith('-') || /^\w+=/.test(word) || PYTHON.test(word) || LAUNCHERS.has(word) || TAKES_VALUE.has(word);
}
