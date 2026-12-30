import { parse } from 'yaml';
import { field } from '../field.ts';
import { fits } from '../job-name.ts';

export interface Step {
  name: string;
  run: string;
  /** Undefined when it is an expression, which only GitHub can evaluate. */
  continueOnError: boolean | undefined;
  /** Has an `if:`, so it may not have run. */
  conditional: boolean;
}

export type JobSteps = { status: 'unreadable'; reason: string } | { status: 'read'; steps: Step[] };

// Only steps with a `run:` command are returned: an action's own code is not in the workflow file.
export function readSteps(workflow: string, jobName: string): JobSteps {
  let document: unknown;
  try {
    // A YAML warning quotes the file on stderr, where a runner would obey a line such as `::error::`.
    document = parse(workflow, { logLevel: 'error' });
  } catch (error) {
    return { status: 'unreadable', reason: String(error) };
  }
  const matches = Object.entries(field(document, 'jobs') ?? {}).flatMap(([id, job]) => stepsIfShownAs(jobName, id, job));
  const steps = matches[0];
  if (matches.length !== 1 || !Array.isArray(steps)) return { status: 'unreadable', reason: `not exactly one job "${jobName}" with steps in the workflow` };

  return { status: 'read', steps: steps.flatMap(toStep) };
}

// GitHub shows a job by its `name:`, or else its id, and adds the matrix values, `test (3.12)`, and the job of a
// called workflow, `test / unit`. Every job that could be meant must count, even one without steps here, or a wrong
// one could seem to be the only match.
function stepsIfShownAs(jobName: string, id: string, job: unknown): unknown[] {
  const name = field(job, 'name') ?? id;
  // A name that cannot be compared counts as a match without steps.
  if (typeof name !== 'string' || name === '') return [undefined];
  const strategy = field(job, 'strategy');
  // As an expression, it may hold a matrix.
  const mayHaveMatrix = typeof strategy === 'string' || field(strategy, 'matrix') !== undefined;
  const own = mayHaveMatrix ? [name, `${name} (\${{}})`] : [name];
  const called = field(job, 'uses') === undefined ? [] : own.map((template) => `${template} / \${{}}`);
  // A long name may be cut off, and then any job could be meant.
  const mayBeShown = jobName.endsWith('...') || [...own, ...called].some((template) => fits(template, jobName));
  return mayBeShown ? [field(job, 'steps')] : [];
}

function toStep(step: unknown): Step[] {
  const run = field(step, 'run');
  if (typeof run !== 'string') return [];
  const name = field(step, 'name');
  const continueOnError = field(step, 'continue-on-error') ?? false;
  return [{
    name: typeof name === 'string' ? name : run,
    run,
    continueOnError: typeof continueOnError === 'boolean' ? continueOnError : undefined,
    conditional: field(step, 'if') !== undefined,
  }];
}
