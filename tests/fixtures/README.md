# Fixtures

Each folder is one finished run of a workflow whose required job is `test`. Every run is green on GitHub.

| Folder | Must fire | What happened |
|---|---|---|
| `healthy-pytest`, `healthy-vitest`, `healthy-jest` | nothing | 19 of 20 tests ran, 1 skipped |
| `r1-skipped-job` | R1, R4 | `if:` skipped the test job, so it also took 0 s |
| `r2-hidden-failure` | R2 | 2 tests failed under `continue-on-error: true`; the report lists them |
| `r3-fewer-tests` | R3 | Only one test file ran: 8 tests, median 19 |
| `r4-too-fast` | R4 | The test step was skipped and an old report came from the cache: 9 s, median 61 s |
| `r5-nothing-ran` | R5, R3 | All 20 tests skipped, so 0 is also far below the median |
| `r6-no-report` | R6 | The runner was never told to write a report |

## Files

- `junit.xml`: real output of pytest 9.2, Vitest 5.1 or jest-junit on a small sample suite. Host name, date and paths were replaced; only R4's report is older than its run. Absent when the run wrote none.
- `jobs.json`: written by hand in the shape of GitHub's "list jobs for a workflow run" response, copied from this repo's own runs and cut to the fields the rules need; the `Post Run` steps are left out. A skipped job has no steps and equal start and end times, as in the real response.
- `workflow.yml`: written by hand; never run on GitHub.
- `history.json`, one file shared by every run: five earlier default-branch runs, newest last, with job times and executed tests. Our own format, not GitHub's; it may change in M2.
