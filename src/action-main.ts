import { appendFileSync, writeFileSync } from 'node:fs';
import { action } from './action.ts';
import { githubGet } from './github/api.ts';

const { GITHUB_TOKEN, GITHUB_STEP_SUMMARY = '', GITHUB_OUTPUT = '', COUNT_FILE = '' } = process.env;
const { log, summary, saved, code } = await action(process.env, githubGet(GITHUB_TOKEN));
console.log(log);
appendFileSync(GITHUB_STEP_SUMMARY, summary);
if (saved) {
  writeFileSync(COUNT_FILE, `${String(saved.count)}\n`);
  appendFileSync(GITHUB_OUTPUT, `count-name=${saved.name}\n`);
}
process.exitCode = code;
