import { parseArgs } from 'node:util';
import { check, type Result } from './check.ts';
import { loadRun, type Get } from './github/run.ts';
import { readReport } from './report/junit.ts';
import { exitCode } from './verdict.ts';

const USAGE = 'usage: ci-trust check --repo <owner/name> --run <id> --report <file> --test-job <name> [--test-command <command>] [--require <job>]... [--baseline <label>] [--json]';

export async function main(args: string[], get: Get): Promise<{ output: string; code: number }> {
  const options = parse(args);
  if (options === undefined) return { output: USAGE, code: exitCode('unknown') };

  const { result } = await judge(options, get);
  const toJson = () => JSON.stringify(result, (_, value: unknown) => (typeof value === 'string' ? plain(value) : value), 2);
  return { output: options.json ? toJson() : toText(result), code: exitCode(result.verdict) };
}

interface Options {
  repo: string;
  run: string;
  report: string;
  testJob: string;
  /** Counts as a test command besides the known ones. */
  testCommand: string | undefined;
  require: string[];
  /** Only earlier runs with the same label are compared; empty for no label. */
  baseline: string;
}

export async function judge({ repo, run, report: path, testJob, testCommand, require, baseline }: Options, get: Get): Promise<{ result: Result; executed: number | undefined }> {
  const evidence = await loadRun(get, repo, run, testJob, baseline);
  const report = readReport(path);
  return { result: check(testJob, require, { ...evidence, report }, testCommand), executed: report.status === 'read' ? report.executed : undefined };
}

function parse(args: string[]) {
  const string = { type: 'string' } as const;
  try {
    const { positionals, values } = parseArgs({
      args,
      allowPositionals: true,
      options: {
        repo: string,
        run: string,
        report: string,
        'test-job': string,
        'test-command': string,
        require: { type: 'string', multiple: true, default: [] },
        baseline: { type: 'string', default: '' },
        json: { type: 'boolean', default: false },
      },
    });
    const { repo = '', run = '', report, 'test-job': testJob, 'test-command': testCommand, require, baseline, json } = values;
    if (positionals.join(' ') !== 'check' || !/^(?!\.+\/)[\w.-]+\/(?!\.+$)[\w.-]+$/.test(repo) || !/^\d+$/.test(run)) return undefined;
    return report && testJob ? { repo, run, report, testJob, testCommand, require, baseline, json } : undefined;
  } catch {
    return undefined;
  }
}

export function toText({ verdict, findings, unproven }: Result): string {
  return [
    verdict,
    ...findings.map(({ rule, evidence }) => plain(`${rule}: ${evidence}`)),
    ...unproven.map((reason) => plain(`not proven: ${reason}`)),
  ].join('\n');
}

// Job names and error messages can come from strangers. On one line, after our own text, they cannot pass a
// runner command such as `::error::`; the older `##[error]` form may work anywhere in a line.
function plain(text: string): string {
  return text.replaceAll(/[\p{Cc}\p{Cf}\u2028\u2029]+/gu, ' ').replaceAll('##[', '# #[');
}
