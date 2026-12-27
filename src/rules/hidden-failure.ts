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
  const statements = statementsOf(step);
  const setting = [
    ...(step.continueOnError && statements.some(runsTests) ? ['continue-on-error: true'] : []),
    ...(statements.some(endsInTrue) ? ['|| true'] : []),
  ];
  // Quoted as JSON so that a name with a line break stays on one line.
  return setting.map((name) => `test step ${JSON.stringify(step.name)} can hide failures with "${name}"`);
}

/** Why a test command could fail without failing the job, in ways R2 does not report. */
export function unprovenCommands(steps: Step[]): string[] {
  const testSteps = steps.filter((step) => statementsOf(step).some(mentionsTests));
  if (testSteps.length === 0) return ['no step runs a known test command, so a failure could go unseen'];
  return testSteps
    .filter((step) => !failsWithItsTests(step))
    .map((step) => `test step ${JSON.stringify(step.name)} could pass although its test command failed`);
}

// Accepts only the plain forms, because a shell has too many ways to drop an exit code to list them all.
function failsWithItsTests(step: Step): boolean {
  const statements = statementsOf(step);
  // A pipe or `||` may follow a whole block, so one anywhere in the step counts.
  if (step.continueOnError === undefined || statements.some((statement) => /\||\bset \+/.test(statement))) return false;
  return statements.filter(mentionsTests).every((statement) => {
    // The shell goes on after `npm test && x` fails, so only the last command may be the test.
    const [last = '', ...before] = statement.split('&&').reverse();
    return isTestCommand(last) && !/[&()!]/.test(unquoted(last)) && !before.some(runsTests);
  });
}

function mentionsTests(statement: string): boolean {
  return runsTests(statement.replace(/^\s*(if|elif|while|until)\s/, ''));
}

function statementsOf(step: Step): string[] {
  return step.run
    .replaceAll(/\\\r?\n/g, '')
    .split('\n')
    .flatMap((line) => line.replace(/(^|\s)#.*/, '').split(';'));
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
  for (const word of unquoted(command).trim().split(/\s+/)) {
    if (RUNNER.test(word) || (packageManager && TEST_SCRIPT.test(word))) return true;
    packageManager ||= PACKAGE_MANAGERS.has(word);
    if (!maybeValue && !isPrefix(word)) return false;
    // The word after a flag may be its value, as in `pnpm --filter web test`.
    maybeValue = word.startsWith('-') || TAKES_VALUE.has(word);
  }
  return false;
}

// Quoted text with spaces is one argument, as in `python -c "import pytest"`, not a command.
function unquoted(command: string): string {
  return command.replaceAll(/"[^"]*"|'[^']*'/g, (text) => (/\s/.test(text) ? 'text' : text.slice(1, -1)));
}

function isPrefix(word: string): boolean {
  return word.startsWith('-') || /^\w+=/.test(word) || PYTHON.test(word) || LAUNCHERS.has(word) || TAKES_VALUE.has(word);
}
