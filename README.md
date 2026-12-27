# ci-trust

**A green check says nothing failed. It does not say anything ran.** `ci-trust` is a command-line tool, and later a GitHub Action, that tells you whether a CI result is evidence.

> **Status: early.** Nothing is published yet, and no run is called trusted until test counts can be compared too. The design and build order are in [PLAN.md](PLAN.md).

From a clone, with Node 24 and `pnpm install`:

```bash
node src/main.ts check --repo owner/name --run 123456 --report junit.xml --test-job test
```

It prints `suspicious` (exit code 1) or `unknown` (2) with the reasons. Set `GH_TOKEN` for private repos, and for more than a few checks an hour: each one makes about 14 requests, and GitHub allows 60 an hour without a token.

## What it will catch

- A required job that was skipped, which GitHub [reports as success](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions).
- A run that executed far fewer tests than recent runs, or finished far too fast.
- A test step whose failure is hidden by `continue-on-error` or `|| true`.
- A test report that is missing, empty or all skipped.

Later: telling a flaky failure from a real bug by rerunning it, and checking a proposed fix by breaking the code on purpose.

## Related tools

[zerocase](https://pypi.org/project/zerocase/) puts a floor under the number of tests in one report and already does that well. `ci-trust` looks at the whole workflow run and its history. [PLAN.md](PLAN.md#2-what-already-exists) has the comparison.

## Contributing

Read [AGENTS.md](AGENTS.md) (rules for people and coding agents) and [docs/slop-prevention.md](docs/slop-prevention.md). MIT licensed.
