import { parse } from 'yaml';
import { field } from '../field.ts';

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

// GitHub shows a job by its `name:`, or else its id, and adds the matrix values: `test (3.12)`.
function stepsIfShownAs(jobName: string, id: string, job: unknown): unknown[] {
  const name = field(job, 'name') ?? id;
  // A name that cannot be compared, such as one with an expression, counts as a match without steps.
  if (typeof name !== 'string') return [undefined];
  const expression = name.indexOf('${{');
  if (expression >= 0) return jobName.startsWith(name.slice(0, expression)) ? [undefined] : [];
  const hasMatrix = field(field(job, 'strategy'), 'matrix') !== undefined;
  return jobName === name || (hasMatrix && jobName.startsWith(`${name} (`)) ? [field(job, 'steps')] : [];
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
