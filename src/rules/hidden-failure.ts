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
// Such as `[ -d web ] || exit 0`: the step passes without reaching its last command.
const EARLY_EXIT = /\bexit\b(?!\s+[1-9])/;
const QUOTED = /"(?:\\[^]|[^"\\])*"|'[^']*'/g;
// A line that goes on, a comment, an escaped quote, or quoted text.
const NOT_PLAIN = new RegExp(String.raw`\\\r?\n|(?<!\S)#.*|\\["'\\]|${QUOTED.source}`, 'g');
const TAKES_VALUE = new Set(['workspace', 'timeout']);

export function hiddenFailure(jobConclusion: string, job: JobSteps, report: Report, testCommand = ''): Finding | undefined {
  const problems = job.status === 'read' ? job.steps.flatMap((step) => hiddenBy(step, testCommand)) : [];
  if (jobConclusion === 'success' && report.status === 'read' && report.failed > 0) {
    problems.push(`the test job passed but ${String(report.failed)} of ${String(report.total)} tests in its report failed`);
  }
  return problems.length > 0 ? { rule: 'R2', evidence: problems.join('; ') } : undefined;
}

function hiddenBy(step: Step, testCommand: string): string[] {
  const statements = statementsOf(step.run);
  const setting = [
    ...(step.continueOnError && statements.some((statement) => runsTests(statement, testCommand)) ? ['continue-on-error: true'] : []),
    ...(statements.some((statement) => endsInTrue(statement, testCommand)) ? ['|| true'] : []),
  ];
  // Quoted as JSON so that a name with a line break stays on one line.
  return setting.map((name) => `test step ${JSON.stringify(step.name)} can hide failures with "${name}"`);
}

/** Why a test command could fail, or not run, without failing the job, in ways R2 does not report. */
export function unprovenCommands(steps: Step[], testCommand = ''): string[] {
  const testSteps = steps.filter((step) => unquotedStatements(step).some((statement) => mentionsTests(statement, testCommand)));
  return [
    ...(testSteps.some((step) => !step.conditional) ? [] : ['no step without an "if:" runs a known test command, so a failure could go unseen']),
    ...testSteps
      .filter((step) => !failsWithItsTests(step, testCommand))
      .map((step) => `test step ${JSON.stringify(step.name)} could pass although its test command failed`),
  ];
}

// The last command decides the result of a step in every shell. After an earlier one fails, PowerShell goes on,
// and so does bash inside a condition or a list, or after `set +e`.
function failsWithItsTests(step: Step, testCommand: string): boolean {
  const statements = unquotedStatements(step);
  // A quote that is left has no partner, as in a text with "don't", so other quotes can be paired wrongly.
  const paired = !/["']/.test(statements.join(' '));
  const last = statements.pop() ?? '';
  const plain = !/[|()!`]|(?<!&)&(?!&)/.test(last.replaceAll(/>&\d/g, ''));
  return step.continueOnError !== undefined && plain && paired && runsTests(last, testCommand) && !statements.some((statement) => mentionsTests(statement, testCommand) || EARLY_EXIT.test(statement));
}

function mentionsTests(statement: string, testCommand: string): boolean {
  return runsTests(statement.replace(/^\s*((then|else|do)\s+)?(if|elif|while|until)\s/, ''), testCommand);
}

// Reads the whole step at once, because quoted text can go on over several lines, as can a command after `||`.
// What starts first counts: a `#` in a test name does not start a comment, nor an apostrophe in a comment a quote.
function unquotedStatements(step: Step): string[] {
  const run = step.run
    .replaceAll(NOT_PLAIN, (text) => {
      if (/^\\["'\\]/.test(text)) return '_';
      // More likely two apostrophes with commands in between, so the quote stays and nothing is proven.
      if (/^["']/.test(text) && text.includes('\n') && /\|\||\bexit\b/.test(text)) return '"';
      return /^["']/.test(text) ? unquoted(text) : '';
    })
    .replaceAll(/(\|\|?|&&)\s*\n/g, '$1 ');
  return statementsOf(run).filter((statement) => statement.trim() !== '');
}

function statementsOf(run: string): string[] {
  return run
    .replaceAll(/\\\r?\n/g, '')
    .split('\n')
    .flatMap((line) => line.replace(/(^|\s)#.*/, '').split(';'));
}

function endsInTrue(statement: string, testCommand: string): boolean {
  return statement
    .split(/\|\|\s*true\b/)
    .slice(0, -1)
    .some((before) => runsTests(openGroup(before), testCommand));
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

function runsTests(statement: string, testCommand: string): boolean {
  const named = wordsOf(testCommand);
  return statement.split(/&&|[|()]/).map((command) => wordsOf(unquoted(command))).some((words) => isNamed(words, named) || isTestCommand(words));
}

// Only launchers may come before the named command. After a flag nothing tells its value from the command, so
// `uvx --with tox ruff` must not count as `tox`; the owner can name the whole command instead.
function isNamed(words: string[], named: string[]): boolean {
  const last = words.findIndex((word) => mayTakeValue(word) || !isPrefix(word));
  return named.length > 0 && words.slice(0, last + 1).some((_, start) => named.every((word, index) => word === words[start + index]));
}

// Looks only at the command position, so `pip install pytest` and `eslint src test` do not count.
function isTestCommand(words: string[]): boolean {
  let packageManager = false;
  let maybeValue = false;
  for (const word of words) {
    if (RUNNER.test(word) || (packageManager && TEST_SCRIPT.test(word))) return true;
    packageManager ||= PACKAGE_MANAGERS.has(word);
    if (!maybeValue && !isPrefix(word)) return false;
    // The word after a flag may be its value, as in `pnpm --filter web test`.
    maybeValue = mayTakeValue(word);
  }
  return false;
}

function wordsOf(command: string): string[] {
  return command.split(/\s+/).filter((word) => word !== '');
}

// Quoted text is one argument, as in `python -c "import pytest"`, not a command, a comment or the end of one.
function unquoted(command: string): string {
  return command.replaceAll(QUOTED, (text) => (/[\s#;\\]|^.+["']./.test(text) ? 'text' : text.slice(1, -1)));
}

function isPrefix(word: string): boolean {
  return mayTakeValue(word) || /^\w+=/.test(word) || PYTHON.test(word) || LAUNCHERS.has(word);
}

function mayTakeValue(word: string): boolean {
  return word.startsWith('-') || TAKES_VALUE.has(word);
}
