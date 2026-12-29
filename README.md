# ci-trust

**A green check says nothing failed. It does not say anything ran.** `ci-trust` is a GitHub Action and a command-line tool that tells you whether a CI result is evidence.

> **Status: early.** Nothing is published, and the limits for "far fewer tests" and "far too fast" are guesses until they are measured on real runs. The design and build order are in [PLAN.md](PLAN.md).

## In a workflow

Add a last job that runs even when the others did not, and upload the report unzipped:

```yaml
permissions:
  contents: read
  actions: read

jobs:
  test:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v7
      - run: pytest --junitxml=junit.xml
      - uses: actions/upload-artifact@v7
        if: always()
        with:
          path: junit.xml
          archive: false

  ci-trust:
    needs: test
    if: always()
    runs-on: ubuntu-latest
    steps:
      - uses: actions/download-artifact@v8
        with:
          pattern: junit.xml # unlike `name`, does not fail when the report is missing
          merge-multiple: true
      - uses: CHAOLIN99/ci-trust@main # nothing is released yet; pin a commit
        with:
          test-job: test
          report: junit.xml
```

**ci-trust does not replace your required checks.** A test job that failed or was cancelled gives `unknown`, so the ci-trust job stays green. Keep the test job, and the jobs in `require`, as required checks too.

`suspicious` fails the job. `unknown` is a warning: it needs 5 successful runs on the default branch to compare with, and failing those would mean never getting them. The reasons are on the run's summary page. `require` lists other jobs that must have passed for `trusted`, one per line; put them in `needs:` too. Look at the first summary: "is not in the run" means that a job name is wrong, and then a skipped job goes unnoticed. If it could read the report and found nothing suspicious, the Action also uploads a small file that holds the number of tests.

### After removing tests on purpose

A run with over 30% fewer tests than usual, or one that takes under a quarter of the usual time, is `suspicious`. If you meant it, set `baseline` in the same PR, to any text (in quotes if it looks like a number):

```yaml
        with:
          test-job: test
          report: junit.xml
          baseline: removed-old-tests
```

Runs are compared only with runs that have the same text, so this starts a new history: `unknown` until 5 runs on the default branch have passed. Keep the text until the next such change: without it, the runs from before count again. Review a change of `baseline` with care, because tests lost by accident in the same PR go unnoticed.

## On the command line

From a clone, with Node 24 and `pnpm install`:

```bash
node src/main.ts check --repo owner/name --run 123456 --report junit.xml --test-job test
```

Add `--baseline <label>` if the workflow sets one. It prints `trusted` (exit code 0), `suspicious` (1) or `unknown` (2), with the reasons. Set `GH_TOKEN` for private repos, and for more than two checks an hour: each one makes about 26 requests, and GitHub allows 60 an hour without a token.

## What `trusted` means

No sign that this green result is an accident. It does not protect against someone who fakes a result on purpose: whoever controls the workflow can upload any report. A run is `trusted` only when nothing below was found and all of this holds:

- Every required job passed, and there is enough history to compare with.
- The run uploaded this exact report while the test job ran. Upload it unzipped (`archive: false`): GitHub lists the SHA-256 of the uploaded file, and a zip has another one.
- Every test suite in the report has a time at which the test job ran, so an old report from a cache does not count.
- A step without an `if:` runs pytest, Vitest, Jest or a package manager's test script directly, as the last thing the step does. After `./ci.sh`, `npm test | tee log` or another command on the next line, the answer is `unknown`. It does not check that this command wrote the report; [PLAN.md](PLAN.md#3-rules) lists the known gaps.

## What it catches

- A required job that was skipped, which GitHub [reports as success](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-jobs-with-conditions).
- A run that executed far fewer tests than recent runs, or finished far too fast. Both need at least 5 earlier runs on the default branch, and the first also needs each run to save its test count, which the Action does.
- A test step whose failure is hidden by `continue-on-error` or `|| true`, or a passed test job whose report lists failed tests.
- A test report that is missing, empty or all skipped.

Later: telling a flaky failure from a real bug by rerunning it, and checking a proposed fix by breaking the code on purpose.

## Related tools

[zerocase](https://pypi.org/project/zerocase/) puts a floor under the number of tests in one report and already does that well. `ci-trust` looks at the whole workflow run and its history. [PLAN.md](PLAN.md#2-what-already-exists) has the comparison.

## Contributing

Read [AGENTS.md](AGENTS.md) (rules for people and coding agents) and [docs/slop-prevention.md](docs/slop-prevention.md). MIT licensed.
