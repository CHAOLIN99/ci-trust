#!/usr/bin/env node
// Node ends a crash with exit code 1, which here would mean `suspicious`.
process.exitCode = 2;
try {
  const { main } = await import('./cli.ts');
  const { githubGet } = await import('./github/api.ts');
  const { output, code } = await main(process.argv.slice(2), githubGet(process.env.GH_TOKEN || process.env.GITHUB_TOKEN));
  console.log(output);
  process.exitCode = code;
} catch {
  console.log('unknown\nnot proven: ci-trust itself failed; are its dependencies installed?');
}
