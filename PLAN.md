# Plan: ci-trust

Written 2026-12-25. Status: M4 done, v0.1.0 released; M5 is not decided. A changed decision updates this file in the same PR.

## 1. Goal

Answer one question about a GitHub Actions run: **is this result evidence, or did it only look like it?**

- **False green:** the check passed without testing what it claims to test.
- **False red:** the check failed for a reason unrelated to the change.

Users: maintainers of TypeScript and Python projects on GitHub Actions.

**Success:** a few real problems found in other people's projects, each checked by hand, reported one at a time by a person, and accepted by the maintainers.

## 2. What already exists

| Tool | Covers | Leaves open |
|---|---|---|
| [zerocase](https://pypi.org/project/zerocase/) | Zero or all-skipped tests in one JUnit, TAP, lcov or ESLint report | Jobs that never started, history, workflow settings |
| [neverran](https://skillsmp.com/creators/gillmacedo/neverran) | Tests that never ran, for Go | TypeScript, Python |
| [Trunk](https://docs.trunk.io/flaky-tests/detection/skipped-test-monitor) | Skipped-test monitoring in a hosted product | Local, open-source use |
| [alls-green](https://github.com/re-actors/alls-green) | Fails when a job in `needs:` was skipped or failed, unless allowed | What happened inside a job that passed, history |

zerocase 0.1.7 was run on the [fixtures](tests/fixtures/README.md) on 2026-12-25; the other tools were not run; alls-green was read in its own README. zerocase ran as a final job that always runs and downloads the report.

| Fixture | zerocase | Why |
|---|---|---|
| Three healthy runs | passes | Correct |
| R1 skipped job | catches, indirectly | The report is missing. It cannot say the job was skipped, and a required job that writes no report (lint, build) is invisible to it |
| R2 hidden failure | misses | Prints "2 failed" but never judges failures. Wrapping the test command does not help: `\|\| true` hides its exit code too |
| R3 fewer tests | only with a hand-set floor | Passes by default; caught with `--min 14` |
| R4 too fast | misses | `--took-at-least` times only the command it wraps, against a hand-set floor. Here the test step was skipped, so a wrapper there never starts |
| R5 nothing ran | catches | |
| R6 no report | catches | |

**Decision: build it.** The stop condition was that zerocase already catches the workflow-level cases, and it does not. What is new is R2, R4, and R3 without a number to maintain. R1 (alls-green), R5 and R6 (zerocase) are needed for a complete verdict but are not new.

## 3. Rules

| Rule | Fires when | Input |
|---|---|---|
| R1 skipped job | A job the user listed as required concluded `skipped` | GitHub API |
| R2 hidden failure | A test step has `continue-on-error: true` or ends in `\|\| true`, or the test job passed while its report lists failed tests | Workflow file, JUnit XML |
| R3 fewer tests | Executed tests fell more than 30% below the median of recent default-branch runs | JUnit XML, history |
| R4 too fast | The test job took under 25% of the median of recent runs | GitHub API |
| R5 nothing ran | Zero tests executed, counting skipped tests as not executed | JUnit XML |
| R6 no report | The test job passed but the expected report is missing or unreadable | Files |

R3 and R4 need at least 5 earlier runs; below that they answer "not enough history". Both limits were measured in M4 and kept; for the 30%, a change to 20% waits for the owner.

**Recent runs** (R3, R4) means up to 10 runs of the same workflow on the default branch that succeeded and were created before this one. Runs from forks are left out before the 10 are taken, and only those with exactly one job of that name, which passed, count. R3 also needs each run to have saved its count: an artifact named `ci-trust-<first 8 hex digits of the job name's SHA-256>-<count>`. With a `baseline` label, the hash also covers the label, and both rules use only runs that saved a count under it: after a deliberate change the owner sets a new label, and both answer "not enough history" until 5 runs have it. The other rules do not change. Known gap: a new label in the pull request that loses tests by accident hides the loss, so a person has to look at a change of the label. R4 judges a job that passed or was skipped, because one that failed or was cancelled does not look green; R3 judges every report it can read. Known gap: a workflow that never runs on the default branch has no history.

**Executed** means the report does not mark the test as skipped or todo. A test that broke in setup or import still counts: reports do not reliably tell it apart, and it turns the job red. A hidden red job is R2's subject.

**Test step** (R2) means a step whose command calls pytest, Vitest, Jest or a package manager's test script, directly or through a launcher such as `npx` or `uv run`. A custom script such as `./ci.sh` is not recognized, and its failed tests are found only if the report lists them, unless the owner names it in `test-command`. Then a command that starts with exactly those words, or has them after a launcher such as `uv run`, counts too, under the same limits. After a flag they do not count, because nothing tells the flag's value from the command: then the owner names the whole command. The tool trusts the owner on this: it cannot tell that `tox` with `--notest` runs no tests. jest-junit leaves out a test file that failed to load unless `reportTestSuiteErrors` is on. `continue-on-error` counts only when it is literally `true`: an expression cannot be evaluated from the file. In a job's `name:`, an expression can stand for any text. If more than one job of the workflow file could be the test job, or it is in a called workflow, the steps are unreadable. Known gaps, about which M4 says little, because it recognized a test command in only 5 of 20 repos: a later step that checks the outcome itself still raises an alarm, and `continue-on-error` on the whole job is not looked at.

**Verdicts and exit codes:** `trusted` 0, `suspicious` 1 (a rule fired, with the evidence printed), `unknown` 2 (something was missing or not proven). Unknown is never shown as trusted: that would be the bug this tool looks for.

**Trusted** means no sign that the green result is an accident, not proof against someone who fakes one: whoever controls the job can upload any report. It needs all of this:
- No rule fired, and every input was read, with at least 5 earlier runs for R3 and for R4.
- Every required job concluded `success`.
- The report's SHA-256 is that of a file the run uploaded while the test job ran.
- Every suite with tests has a `timestamp` within the test job's time. One without a time zone is read as UTC, which jest-junit writes; on a runner in another zone the answer is `unknown`.
- A step without an `if:` runs a known test command, or the one in `test-command`. In every step that runs one, it is part of the last statement, with no pipe, `||`, `!`, `&`, backticks or parentheses, nothing before it exits the step early as passed, and `continue-on-error` is not an expression. The last command decides a step's result in every shell; an earlier one may fail unseen.

Known gaps: a known runner that is only the value of a flag, as in `uv run --with pytest ruff check .`, a folder named `test` after a flag, as in `pnpm --silent eslint test`, an expression such as `${{ matrix.extra }}` whose text holds `|| true`, a test script in `package.json` that hides its own failure, a `trap` that changes the exit code, `continue-on-error` on the whole job, a pull request whose merged workflow file differs from the one at its head commit, and a report written by something else than the known command, such as a custom script in the same job or another job that ran at the same time.

**In the Action** `suspicious` fails the job, and `unknown` is a warning that does not: a red run is not a successful one, so a new project would never collect the 5 runs R3 and R4 need. Empty inputs fail the job; a job name that is not in the run is only `unknown`. A failed or cancelled job is `unknown` too, so the jobs it judges must stay required checks. Known gap: the count is also saved when history could not be read, so a short run that R3 could not judge joins the history; the median absorbs one such run.

## 4. Design

| Decision | Choice | Why |
|---|---|---|
| Language | TypeScript strict, Node 24 | Runs directly as a GitHub Action; reads reports from any language |
| Shape | `src/rules/` (pure functions), `src/github/` (API), `src/report/` (JUnit), `src/workflow/` (workflow file), `src/cli.ts`, `src/action.ts` | Rules can be tested without a network |
| History | Job times from the API; test counts from the name of a small artifact each run uploads | No server and no database; GitHub lists artifact names, so nothing is downloaded or unzipped |
| Permissions | `contents: read`, `actions: read` | Nothing it does needs write access |
| Network | GET requests to `api.github.com` only: the run, its jobs, its workflow file at the head commit, its uploads, the repository's default branch, and the list, jobs and artifact names of up to 10 earlier runs | For a pull request GitHub ran the merged version of that file, which can differ |
| XML | `fast-xml-parser` and `fast-xml-validator`, for test reports | Node has no XML parser and a handwritten one could miscount; the parser alone accepts a file cut off halfway |
| Action | A composite action: `node dist/action.js`, then `actions/upload-artifact` for the count | Uploading from our own code would need a large runtime dependency. It uses the runner's Node |
| YAML | `yaml` | Node has no YAML parser; this one has no dependencies of its own |
| Tests | Vitest, with saved API responses and reports | Repeatable, no rate limits |

The Action must run in its own final job with `if: always()` and `needs:` on the jobs it judges. Without `always()` it is skipped together with them, and a skipped job reports success.

## 5. Milestones

One checkbox is one PR of at most 400 changed lines. A deep clean follows every third merged PR.

**M0: setup**
- [x] Scaffold: pnpm, TypeScript, Vitest, ESLint. `pnpm verify` runs typecheck, lint, tests, `knip` and `jscpd`, with every M0 rule listed in `docs/slop-prevention.md` turned on; Stryker runs by hand; `check.yml` installs Node and pnpm. Done when CI fails on a planted unused export and on a planted duplicate.
- [x] Fixtures: one saved workflow run per rule, plus three healthy ones. Run zerocase on them and record what it catches in section 2.

**M1: rules that need no history**
- [x] JUnit reader for Vitest, Jest and pytest output, then R5 and R6.
- [x] R2, from the workflow file and the report.
- [x] R1, from saved API responses.
- [x] CLI: `ci-trust check --repo <owner/name> --run <id> --report <file> --test-job <name>`, with `--require <job>` (repeatable) and `--json`. `--test-job` names the job that wrote the report and is always required. The verdict is at best `unknown` unless the report, the workflow file and the whole job list were read, and for every required name the list has at least one job and all jobs with that name concluded `success` or `skipped`. A required `test (3.12)` or `call / test` may be absent when the whole matrix or called workflow was skipped (verified on 2026-12-29): GitHub then lists one skipped job instead. A called workflow and a matrix job without a `name:` are listed under the plain name, `test` ([one](https://github.com/vuejs/core/actions/runs/52622516067), [other](https://github.com/fastapi/fastapi/actions/runs/52324379400)); a `name:` with an expression is listed unfilled, as `test (${{ matrix.py }})` ([run](https://github.com/vitejs/vite/actions/runs/51569234008)). R1 does not fire on it: the verdict is `unknown`, and the reason names each skipped job whose name fits. The owner chose this over `suspicious`, which would have been a false alarm in 52 of the 1,000 runs measured in M4.

**M2: rules that need history**
- [x] R4, from job times.
- [x] Trial: this repo's CI uploads its report unzipped, and its count. GitHub lists the count in the name and the SHA-256 of the report itself. A full rerun can use the same names, and the list then has only the files of the newest attempt. Not tried: rerunning only the failed jobs.
- [x] R3, and R4 on the default branch too. A run in which a rule fired must save no count; the Action sees to that.
- [x] Tie the report to the run: its SHA-256 is that of an artifact uploaded while the test job ran. That shows this run uploaded the report, not that the tests ran in it: a report from a cache matches too, and GitHub does not say which job made an upload. Only a file uploaded unzipped (`archive: false`) can match.
- [x] Allow `trusted`, on the evidence listed in section 3. The upload action computes an artifact's SHA-256 and sends it to GitHub; no documentation says that GitHub checks it. That does not matter here: whoever could send a false one could also upload a false report.

**M3: GitHub Action**
- [x] `action.yml` with a job summary, which saves the test count unless a rule fired; `dist/` is built and CI checks that it matches the source. `unknown` is a warning.
- [x] Install it on one of the author's own repos and make a test job skip on purpose. Done when the Action turns red. In [this run](https://github.com/CHAOLIN99/cross-cultural-norm-violation-probe/actions/runs/52366275182) of [PR 8](https://github.com/CHAOLIN99/cross-cultural-norm-violation-probe/pull/8) GitHub accepted the skipped `test` job as a passed required check, while `ci-trust` failed on R1 and R4 and saved no count.

**M4: measure**

Method for R1, R2 and R4, written before any rule ran on these repos. The script is `measure/`, the repos and jobs are in `measure/targets.ts`: well-known active projects picked by hand, one main test job each, so the result does not speak for all repos.
- It takes the 50 newest green runs per repo, from any branch, and only reads. That is about 2,600 requests per half, more when the runs share little history, so one half per hour. A run in which every job was skipped is not green on GitHub and is missing here.
- Every alert gets one label. *Real*: the tests did not run and nobody meant that, or a failure of theirs would go unseen and nobody meant that. *Intended*: it was set up on purpose, such as no tests for a change in the docs, or an experimental version that may fail. *Wrong*: the tests ran, and a failure would show. Intended and wrong both count as false alarms. The agent proposes labels with evidence, and the owner confirms them.
- R1: the rate is over the runs that have the job. An absent job is listed apart.
- R2: it judges a setting, which can repeat in all 50 runs, so report it per repo as well as per run. It counts only repos where the test command was recognized; report how many those are.
- R4: a skipped job takes 0 s and is under every limit, so set the limit only on jobs that succeeded, and report the skipped ones apart. On the `tune` half, label every such run that took under 50% of its median. The new limit is the highest of 5%, 10%, ... 50% with at most 1 false alarm per 200 of these runs with enough history. If none qualifies, 25% stays and the result says so. Report the new limit, and today's 25%, on the `test` half. The owner approves any change of the limit.
- It cannot show how many bad runs the rules miss: nobody knows which of these runs were bad.

Method for R3, R5, R6 and the part of R2 that reads the report, written before the full run. The script is `measure/reports.ts`.
- The repos are the 12 in `REPORT_TARGETS`, one test job each. They were found on 2027-01-01 with GitHub's code search among public repos with more than 200 stars, by the rule written there. Most repos keep no report, and those that do may take more care than others.
- One report per repo was opened to check its format, so one run of each was seen before. A 13th repo fell out because it uses Node's own test runner, which this tool does not claim to read: its job passed while its report listed 12 failed tests, because the command ends in `| tee`. It is not in the numbers.
- It takes the 50 newest green runs per repo and up to 10 earlier runs on the default branch for each. The counts come from the reports, which are read as data and not kept. An earlier run whose report lists a failed test or ran none is not compared with, as in the Action. It differs from the Action in two ways: an earlier run that only another rule would have stopped is still compared with, and a run that is left out still uses up one of the 10, where the Action would have turned it red and looked further back. So R3 can be quiet more often here.
- A run whose upload GitHub has deleted is not judged. An upload can also be gone from GitHub's list, so an R6 alert on a run older than the repo keeps its uploads does not count either.
- Alerts get the same labels as above: *real*, *intended* or *wrong*. If the owner has not confirmed them, the result says so.
- R3's limit: on the `reports-tune` half, the smallest drop of 10%, 15%, ... 50% with at most 1 false alarm per 200 runs with enough history. Report it, and today's 30%, on the `reports-test` half. The owner approves any change. With fewer than 5 repos or 300 runs that R3 can judge in both halves together, 30% stays and is called a guess.
- The author's own repos have too little history to measure, and are left out.

- [x] The script and the choice of repos.
- [x] Run it, label every alert, and publish the false-alarm rate, whatever it is.
- [x] A skipped matrix or called workflow, which R1 does not see (52 of the 1,000 runs below; none looks like an accident, judging by titles, changed files and, for 15 runs of one repo, an `if:` that leaves the tests to the push run). It stays `unknown`, and the reason names each skipped job whose name fits: one in 47 of the 52 runs, two in the other 5, and none in the 25 runs where the job ran under another name.
- [x] Recognize the test command in more than 2 of 20 repos: match job names that hold an expression, and let the owner name the command in `test-command`. Tried on 2026-12-30 on the workflow files of that day: a known command is proven in 5 repos, and in 12 with a fitting `test-command`. In 2 more, R2 can judge the named command, but it is not proven. The owner chose this over recognizing `tox` and names like `test-unit` by default, which risks a wrong `trusted`.
- [x] Measure R2 again, on the repos it can judge since then.
- [x] R3, R5 and R6 need test reports, which most repos do not keep. Measure them on public repos that upload JUnit files, and publish how few that was.
- [x] Give the owner a way to accept a lower test count: the `baseline` label (section 3). Failed runs never join the history, so without it R3 stays red after a deliberate cut of more than 30% of the tests, and R4 after a big speed-up.
- [x] Release v0.1.0 with that result in the README, as a tag and a GitHub release. Not on npm or the GitHub Marketplace.

Result for R1, R2 and R4, run on 2026-12-29, 500 runs per half. The agent proposed the labels and the owner confirmed them. No alert was *real*.

| | `tune` half | `test` half |
|---|---|---|
| R1: alerts / runs that have the job | 0 / 444 | 3 / 479, all *intended* |
| R4 at 25%: alerts / jobs that succeeded | 0 / 444 | 5 / 476, all *intended* |
| R4 at 50%: alerts / jobs that succeeded | 0 / 444 | 11 / 476, 9 *intended* and 2 *wrong* |
| R4 on skipped jobs | none | 3 of 3, the same runs as R1 |
| R2: alerts / runs in repos with a recognized command | 0 / 50, 1 repo | 0 / 50, 1 repo |
| Job absent: skipped under another name / ran under another name | 31 / 25 | 21 / 0 |

- The limit from the `tune` half is 50%, the highest one tried. On the `test` half both it (1 false alarm in 43 runs) and 25% (1 in 95) miss the goal of 1 in 200. The owner kept 25%: 50% found nothing more that was real. A lower limit, 15%, would have met the goal, but picking it from the `test` half would fit it to one repo.
- All 9 *intended* R4 alerts are from that repo. Its job passed without running a test, because a cached result was reused or the change did not affect the package. The job logs show this; they were read for the 11 fast runs only.
- Changed after 9 of the 10 `tune` repos were done: the script tries again when GitHub answers with a server error, which had stopped it at the tenth. No result was known for that repo, and no rule or limit changed.

Result for the rules that read a report, run on 2027-01-01 on 300 runs per half. The agent labelled the alerts; **the owner has not confirmed the labels yet**. No alert was *real*.

| | `reports-tune` half | `reports-test` half |
|---|---|---|
| R2, failed tests in the report of a passed job: alerts / reports read | 0 / 276 | 0 / 282 |
| R3 at 30%: alerts / runs with enough history | 0 / 229 | 0 / 277 |
| R3 at 20%: alerts / runs with enough history | 1 / 229, *wrong* | 0 / 277 |
| R5: alerts / reports read | 0 / 276 | 0 / 282 |
| R6: alerts / passed jobs whose upload GitHub had not deleted | 4 / 280, all *intended* | 0 / 282 |

- The R6 alerts are 3 runs that reused a cached test result, so no test ran and no report was written, and 1 run whose test steps were skipped, most likely because the change did not touch that code. The job logs and steps show the cached results and the skipped steps.
- 8 more R6 alerts in one repo are left out, as the method says: GitHub had deleted uploads that old.
- R3's limit from the `reports-tune` half is 20%. 15% gave 4 alerts and 20% one of those 4, all in one repo and all *wrong*: it splits its tests over 6 jobs, and the split differs from run to run. In each of the 4 runs the 6 jobs together passed about as many tests as in other runs. On the `reports-test` half 20% gave no alert. So 20% meets the goal, but what it would catch beyond 30% was not seen. R3 could judge 11 of the 12 repos.
- These are only green runs of repos that take care to keep a report. That a rule stayed quiet says nothing about what it would miss.

R2's part that reads the workflow file was measured again on 2027-01-01, on the 50 newest green runs of the 20 repos of `TARGETS`: 0 alerts in 250 runs of the 5 repos with a recognized command, 3 in the `tune` half and 2 in the `test` half. That run also gave alerts of rules it was not meant to measure, in the same two repos as before: 5 skipped jobs (R1, and R4 with them) and 8 fast ones (R4). 2 of the fast ones were already labelled in the first measurement; the other 11 alerts were not labelled and are not in any table.

**M5: false red (separate decision after v0.1.0)**
- [ ] Rerun one failing test many times in a clean container, varying order and time. Report the failure rate and the number of runs.
- [ ] Name a likely cause (order, time, randomness, shared state) only when changing that factor changes the result.

**M6: fix with proof (separate decision after M5)**
- [ ] Accept a proposed patch only if the test passes repeated reruns and still fails when the code under test is broken on purpose.

## 6. Risks

| Risk | Response |
|---|---|
| False alarms make people ignore it | Every alert prints its evidence; the false-alarm rate is measured before release |
| Rerunning a stranger's tests runs a stranger's code (M5) | Disposable container, no secrets, no home folder mounted, network off after install |
| Limited disk space on the development Mac | One container image at a time, removed after each run |
| Maintainers are flooded with automated reports | No automated issues or PRs to other people's repos, ever |

## 7. Not planned

A hosted service, CI systems other than GitHub Actions, a dashboard, automatic test quarantine.
