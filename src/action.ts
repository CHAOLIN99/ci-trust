import { judge, toText } from './cli.ts';
import type { Get } from './github/run.ts';
import { countName } from './github/uploads.ts';

export interface Outcome {
  /** Printed to the log, where a line that starts with `::` is a command to the runner. */
  log: string;
  /** Markdown for the summary page of the run. */
  summary: string;
  /** Set when later runs may compare themselves with this one. */
  saved?: { name: string; count: number };
  code: 0 | 1;
}

const NOTES = {
  trusted: 'No sign that this green result is an accident.',
  suspicious: 'This result is not evidence that the tests passed.',
  // Not red: until 5 runs have succeeded there is no history, and a red run never counts as one.
  unknown: 'Something is missing or not proven, so do not read this as trusted.',
};

export async function action(env: NodeJS.ProcessEnv, get: Get): Promise<Outcome> {
  const { GITHUB_REPOSITORY: repo = '', GITHUB_RUN_ID: run = '', REPORT: report, TEST_JOB: testJob, TEST_COMMAND: testCommand, REQUIRE = '', BASELINE: baseline = '' } = env;
  if (!report || !testJob) return failure('the inputs "report" and "test-job" are required');

  const require = REQUIRE.split('\n').map((name) => name.trim()).filter((name) => name !== '');
  const { result, executed } = await judge({ repo, run, report, testJob, testCommand, require, baseline }, get);
  const text = toText(result);
  const { verdict } = result;
  const level = { trusted: 'notice', suspicious: 'error', unknown: 'warning' }[verdict];
  return {
    log: `${text}\n${annotation(level, text)}`,
    // Every line starts with our own words, so none can end the code block.
    summary: `### ci-trust: ${verdict}\n\n${NOTES[verdict]}\n\n\`\`\`\n${text}\n\`\`\`\n`,
    // A count from a run in which a rule fired would make the next bad run look normal.
    ...(verdict !== 'suspicious' && executed ? { saved: { name: countName(testJob, baseline, executed), count: executed } } : {}),
    code: verdict === 'suspicious' ? 1 : 0,
  };
}

function failure(reason: string): Outcome {
  return { log: annotation('error', reason), summary: `### ci-trust did not run\n\n${reason}\n`, code: 1 };
}

function annotation(level: string, text: string): string {
  return `::${level} title=ci-trust::${text.replaceAll('%', '%25').replaceAll('\n', '%0A')}`;
}
