# Slop prevention

Slop is code, tests, docs or PR text that an agent produced, nobody fully understood, and that adds lines without adding value. [AGENTS.md](../AGENTS.md) has the short rules; this file says how each one is checked. Read it before reviewing a PR or changing a check.

## Rules

1. **The author owns every line.** You can explain and defend all of it, whoever or whatever wrote it.
2. **Disclose AI use** in the PR template, and with a `Co-Authored-By:` trailer on the commit.
3. **Evidence, not claims.** "Tests pass" is not a receipt; the command and its output are.
4. **Small PRs.** At most 400 changed lines. More needs a reason and the owner's `large-pr` label.
5. **No deleted or weakened tests** without the owner's explicit agreement.
6. **Writer, reviewer and approver are not the same agent.** An AI review is input; the owner decides when to merge.
7. **Agent docs stay short.** Agents may propose edits; the owner reads them before merging.

## What it looks like, and what catches it

"M0" marks a check that starts with the first code, in the `PLAN.md` setup step.

| Symptom | Caught by | Active |
|---|---|---|
| PR too large to review | `scripts/pr-size.sh` in CI | Yes |
| Agent instructions grow or split into two files | `scripts/check-agent-docs.sh` | Yes |
| Filler words in the main docs | `scripts/check.sh` | Yes |
| Code added without its checks | `scripts/check.sh` | Yes |
| Claims without evidence | PR template, reviewer | Yes |
| Leftovers: unused exports, orphaned files | `knip` | M0 |
| A second copy of an existing helper | `jscpd` | M0 |
| Type escapes (`as any`), deep nesting | ESLint `no-explicit-any`, `complexity`, `max-depth` | M0 |
| Tests that pass whatever the code does | Stryker, run by hand on files changed since the last deep clean | M0 |
| Comments that repeat the code | Reviewer, deep clean | Yes |
| Handling for cases that can't happen | Reviewer, deep clean | Yes |
| An abstraction with one user | Reviewer, deep clean | Yes |
| Tests that only check that a mock was called | Reviewer, deep clean | Yes |

These checks report problems; no GitHub rule blocks a merge that ignores them.

## Reviewer checklist

- Does the PR do its one `PLAN.md` step and nothing else?
- Does a similar helper already exist? Search before answering.
- Break the changed code on purpose: does a test fail?
- Was any test, threshold or lint rule loosened?
- Do the receipts match the commands, and is "what was NOT checked" honest?

## When a check is wrong

Fix the check in its own PR, with the false alarm as the example. Do not add an ignore line to get one PR through.

## Why these rules

- Copy-pasted lines rose from 8.3% to 12.3% of changes between 2020 and 2024 ([GitClear](https://www.gitclear.com/ai_assistant_code_quality_2025_research), a vendor). Hence the duplication check.
- Test commits by agents add mocks more often than those by people, 36% against 28% in repos with more agent activity ([preprint](https://arxiv.org/abs/2602.00409)). Hence the question about breaking the code.
- In a small 2025 trial, experienced developers were 19% slower with AI but believed they were 20% faster ([METR](https://metr.org/blog/2025-07-10-early-2025-ai-experienced-os-dev-study/)). Hence receipts.
- Large projects agree on disclosure, a responsible human, and testing: [LLVM](https://raw.githubusercontent.com/llvm/llvm-project/main/llvm/docs/AIToolPolicy.md), [Linux](https://raw.githubusercontent.com/torvalds/linux/master/Documentation/process/coding-assistants.rst), [Django](https://docs.djangoproject.com/en/dev/internals/contributing/writing-code/submitting-patches).
