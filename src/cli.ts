import { parseArgs } from 'node:util';
import { check, type Result } from './check.ts';
import { loadRun, type Get } from './github/run.ts';
import { readReport } from './report/junit.ts';
import { exitCode } from './verdict.ts';

const USAGE = 'usage: ci-trust check --repo <owner/name> --run <id> --report <file> --test-job <name> [--require <job>]... [--json]';

export async function main(args: string[], get: Get): Promise<{ output: string; code: number }> {
  const options = parse(args);
  if (options === undefined) return { output: USAGE, code: exitCode('unknown') };

  const evidence = await loadRun(get, options.repo, options.run, options.testJob);
  const result = check(options.testJob, options.require, { ...evidence, report: readReport(options.report) });
  const toJson = () => JSON.stringify(result, (_, value: unknown) => (typeof value === 'string' ? plain(value) : value), 2);
  return { output: options.json ? toJson() : toText(result), code: exitCode(result.verdict) };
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
        require: { type: 'string', multiple: true, default: [] },
        json: { type: 'boolean', default: false },
      },
    });
    const { repo = '', run = '', report, 'test-job': testJob, require, json } = values;
    if (positionals.join(' ') !== 'check' || !/^(?!\.+\/)[\w.-]+\/(?!\.+$)[\w.-]+$/.test(repo) || !/^\d+$/.test(run)) return undefined;
    return report && testJob ? { repo, run, report, testJob, require, json } : undefined;
  } catch {
    return undefined;
  }
}

function toText({ verdict, findings, unproven }: Result): string {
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
