import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { githubGet } from '../src/github/api.ts';
import { measure } from './measure.ts';
import { TARGETS } from './targets.ts';

const [half, folder] = process.argv.slice(2);
const targets = TARGETS.filter((target) => target.half === half);
const token = process.env.GH_TOKEN;
if (targets.length === 0 || !folder || !token) throw new Error('usage: GH_TOKEN=... node measure/main.ts <tune|test> <folder>');

mkdirSync(folder, { recursive: true });
for (const target of targets) {
  const file = join(folder, `${target.repo.replace('/', '__')}.json`);
  // Started again, it only asks for the repos that failed.
  if (existsSync(file)) continue;
  try {
    const rows = await measure(target, githubGet(token));
    writeFileSync(file, `${JSON.stringify({ ...target, rows }, null, 2)}\n`);
    console.log(`${target.repo}: ${String(rows.length)} runs, ${String(rows.filter(({ findings }) => findings.length > 0).length)} with a finding`);
  } catch (error) {
    console.error(String(error));
    process.exitCode = 1;
  }
}
