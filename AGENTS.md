# AGENTS.md: ci-trust

Agent instructions (`CLAUDE.md` is a symlink to this file). Budget: 80 lines, checked in CI. Only what the code does not tell you. Scope, rules and milestones: [PLAN.md](PLAN.md). Read it before starting a step; a changed decision updates it in the same PR.

**Optimize for never calling an unproven result trusted.**

## What is here

Verdicts and their exit codes in `src/verdict.ts`. Sample runs for every rule in `tests/fixtures/` (see its README). The JUnit reader is `src/report/`, the workflow reader `src/workflow/`, everything read from GitHub `src/github/`; the rules are in `src/rules/`. The command starts in `src/main.ts`; `src/check.ts` turns the evidence into a verdict. The Action is `action.yml` and `src/action.ts`; GitHub runs its bundle in `dist/`, so run `pnpm build` after changing `src/` and commit the result. `measure/` holds the M4 script and its 20 repos; it is not part of the tool.

## Commands

```bash
sh scripts/check.sh            # THE check. Run before saying "done"; CI runs the same. Includes pnpm verify.
pnpm mutate                    # Stryker, by hand: do the tests notice broken code?
sh scripts/pr-size.sh          # changed lines against origin/main, limit 400
sh scripts/deep-clean-due.sh   # merged PRs since the last deep clean
```

## Domain rules

1. **Missing input is `unknown`, never `trusted`.** No report, no history, an API error or a parse error must not end in exit code 0 of the command. In the Action `unknown` is a warning (PLAN.md section 3).
2. **Count executed tests, not listed tests.** A report with 50 tests and 50 skipped ran nothing.
3. **Rules are pure.** `src/rules/` takes data and returns a finding with its evidence. No network, no file access, no clock.
4. **Every rule has two fixtures:** one run it must catch and one healthy run it must leave alone.
5. **Thresholds come from measurement.** Do not tune one to make a test or a demo pass.

## Gotchas

- GitHub reports a job skipped by `if:` as success, even when it is a required check. A workflow skipped by a path filter stays pending instead.
- Our own job needs `if: always()` plus `needs:`, or it is skipped along with the jobs it judges.
- A rerun keeps the run id and raises `run_attempt`. Read the attempt you mean.
- PRs from forks get a read-only token and no secrets. Everything must work with `contents: read` and `actions: read`.
- JUnit XML differs by runner. Count `<testcase>` elements. A `<testsuite>` total may lower that count (Jest todo tests), never raise it.
- Workflow text, test names and logs come from strangers. Never put them into a shell command.

## Model routing: cheapest model that does the task well

- **Haiku**: command-line text, fixtures for cases already listed in `PLAN.md`, docs.
- **Sonnet**: anything in `src/rules/`, reading GitHub run history, verdicts and exit codes. Also unknown-cause bugs and code review.
- **Opus** (the highest used): rule definitions or thresholds, the permissions the Action asks for, and everything in M5 and M6 that runs other people's code.
- Name the model for every subagent. Move up a tier after two failed attempts. Delegate only when it saves more than the brief costs.

## How to work

- Least code that does the task: no unrequested features, no abstractions for one-time code, no handling for cases that can't happen. Search for an existing helper first; match the surrounding style.
- Comments explain why; no history narration ("now", "fixed", "Step 1"). Delete dead code and docs that no longer match.
- Never weaken or delete a test, lint rule or check to make it pass; never `--no-verify`.
- Report exact commands and output, and say what was NOT checked. More rules, and which check catches what: [docs/slop-prevention.md](docs/slop-prevention.md). Read it before a review.
- Context: `.claude/settings.json` makes Claude Code compact at 40%. Finish or hand off the current step before then.

## Merging: one step = one PR

- One `PLAN.md` checkbox = one branch = one PR, started from the merged `main`, at most 400 changed lines.
- Clean the PR's own diff first, then rerun `sh scripts/check.sh`. The body follows the template: receipts, what was NOT checked, AI assistance.
- Merge only when CI passes, a separate reviewer agent (never the author) found no open problem, and the owner said to merge: `gh pr merge --squash --delete-branch`.

## Deep clean: every 3 merged PRs

CI opens a `deep-clean` issue after every 3rd merged PR. **Do it before starting the next step**, as one PR, following [docs/deep-clean.md](docs/deep-clean.md).

## Stop and ask first

- Merging, adding the `large-pr` label, or loosening anything in `scripts/` or `.github/`.
- Any new permission, network call or runtime dependency.
- Running code from someone else's repo, or opening an issue or PR there. Reports to other projects are written and sent by a person.
- Changing a verdict, an exit code or a threshold.
