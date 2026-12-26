import { parse } from 'yaml';

export interface Step {
  name: string;
  run: string;
  continueOnError: boolean;
}

export type JobSteps = { status: 'unreadable'; reason: string } | { status: 'read'; steps: Step[] };

// Only steps with a `run:` command are returned: an action's own code is not in the workflow file.
export function readSteps(workflow: string, jobId: string): JobSteps {
  let document: unknown;
  try {
    // A YAML warning quotes the file on stderr, where a runner would obey a line such as `::error::`.
    document = parse(workflow, { logLevel: 'error' });
  } catch (error) {
    return { status: 'unreadable', reason: String(error) };
  }
  const steps = field(field(field(document, 'jobs'), jobId), 'steps');
  if (!Array.isArray(steps)) return { status: 'unreadable', reason: `no job "${jobId}" with steps in the workflow` };

  return { status: 'read', steps: steps.flatMap(toStep) };
}

function toStep(step: unknown): Step[] {
  const run = field(step, 'run');
  if (typeof run !== 'string') return [];
  const name = field(step, 'name');
  return [{ name: typeof name === 'string' ? name : run, run, continueOnError: field(step, 'continue-on-error') === true }];
}

function field(node: unknown, name: string): unknown {
  return node instanceof Object && Object.hasOwn(node, name) ? (node as Record<string, unknown>)[name] : undefined;
}
