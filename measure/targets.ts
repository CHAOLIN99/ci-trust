export interface Target {
  repo: string;
  workflow: string;
  /** One main test job on Linux, as GitHub shows it. */
  job: string;
  /** The R4 limit is set on one half and tried on the other. */
  half: 'tune' | 'test';
}

// Chosen by name on 2026-12-29, before any rule ran on these repos. A change after that must be reported with the results.
export const TARGETS: Target[] = [
  { half: 'tune', repo: 'aio-libs/aiohttp', workflow: 'ci-cd.yml', job: 'Test (3.14, ubuntu-24.04-firewall, false)' },
  { half: 'tune', repo: 'pallets/click', workflow: 'tests.yaml', job: '3.14' },
  { half: 'tune', repo: 'psf/black', workflow: 'test.yml', job: 'test (3.14, ubuntu-latest)' },
  { half: 'tune', repo: 'pypa/virtualenv', workflow: 'check.yaml', job: '🧪 test 3.14 - ubuntu-24.04' },
  { half: 'tune', repo: 'python-attrs/attrs', workflow: 'ci.yml', job: 'Tests & Mypy on 3.14' },
  { half: 'tune', repo: 'vitejs/vite', workflow: 'ci.yml', job: 'Build&Test: node-24, ubuntu-latest' },
  { half: 'tune', repo: 'reduxjs/redux-toolkit', workflow: 'tests.yml', job: 'Run local tests against build artifact (React ^19)' },
  { half: 'tune', repo: 'vuejs/core', workflow: 'ci.yml', job: 'test / unit-test' },
  { half: 'tune', repo: 'honojs/hono', workflow: 'ci.yml', job: 'Node.js v24.x' },
  { half: 'tune', repo: 'pmndrs/zustand', workflow: 'test.yml', job: 'test' },
  { half: 'test', repo: 'fastapi/fastapi', workflow: 'test.yml', job: 'test (ubuntu-latest, 3.13, highest, no-deprecation, coverage)' },
  { half: 'test', repo: 'Kludex/starlette', workflow: 'main.yml', job: 'Python 3.14' },
  { half: 'test', repo: 'psf/requests', workflow: 'run-tests.yml', job: 'build (3.14, ubuntu-22.04)' },
  { half: 'test', repo: 'python-poetry/poetry', workflow: 'tests.yaml', job: 'Ubuntu (Python 3.14) / pytest' },
  { half: 'test', repo: 'scrapy/scrapy', workflow: 'ci.yml', job: 'tests (ubuntu, 3.15, py)' },
  { half: 'test', repo: 'typescript-eslint/typescript-eslint', workflow: 'ci.yml', job: 'Run Unit Tests (ubuntu-latest, 24, eslint-plugin, --shard=1/4)' },
  { half: 'test', repo: 'withastro/astro', workflow: 'ci.yml', job: 'Test (astro): ubuntu-latest (node@24)' },
  { half: 'test', repo: 'trpc/trpc', workflow: 'main.yml', job: 'unit and integration tests' },
  { half: 'test', repo: 'nitrojs/nitro', workflow: 'ci.yml', job: 'tests-rollup (ubuntu-latest)' },
  { half: 'test', repo: 'mswjs/msw', workflow: 'ci.yml', job: 'build (Node.js 24)' },
];

export interface ReportTarget extends Omit<Target, 'half'> {
  half: 'reports-tune' | 'reports-test';
  /** The upload that holds the job's JUnit report, and the file in it. */
  artifact: string;
  file: string;
}

// Chosen on 2027-01-01 from public repos that GitHub's code search finds: a pytest, Vitest, Jest or Bun report that this
// tool can read, still there for at least 30 of the 50 newest green runs. One report of each was opened to see that.
// In the order of the alphabet, they go to the two halves in turn.
export const REPORT_TARGETS: ReportTarget[] = [
  { half: 'reports-tune', repo: 'ag-grid/ag-grid', workflow: 'ci.yml', job: 'Unit Tests (1/4)', artifact: 'test-results-1', file: 'reports/workspace.xml' },
  { half: 'reports-test', repo: 'alvinunreal/oh-my-opencode-slim', workflow: 'ci.yml', job: 'Required / Bun from package.json', artifact: 'test-results-bun-pinned', file: 'reports/junit.xml' },
  { half: 'reports-tune', repo: 'AudiusProject/apps', workflow: 'web.yml', job: 'Web Tests', artifact: 'test-results', file: 'report.xml' },
  { half: 'reports-test', repo: 'baserow/baserow', workflow: 'ci.yml', job: 'Backend Tests / Backend Tests (Group 8)', artifact: 'backend-test-reports-group-8', file: 'report.xml' },
  { half: 'reports-tune', repo: 'cordum-io/cordum', workflow: 'ci.yml', job: 'Dashboard Tests', artifact: 'dashboard-vitest-results', file: 'vitest.xml' },
  { half: 'reports-test', repo: 'meta-pytorch/opacus', workflow: 'ci_cpu.yml', job: 'unittest_py39_torch_nightly', artifact: 'unittest-py39-nightly-reports', file: 'junit.xml' },
  { half: 'reports-tune', repo: 'mirli-ai/soundbox', workflow: 'ci.yml', job: 'Node 24', artifact: 'test-report', file: 'junit.xml' },
  { half: 'reports-test', repo: 'MrLesk/Backlog.md', workflow: 'ci.yml', job: 'lint-and-unit-test (ubuntu-latest)', artifact: 'test-results-ubuntu-latest', file: 'test-results.xml' },
  { half: 'reports-tune', repo: 'odysseus-dev/odysseus', workflow: 'ci.yml', job: 'Python tests (pytest 1/6)', artifact: 'pytest-junit-1-6', file: 'pytest-report.xml' },
  { half: 'reports-test', repo: 'openng-org/optimus-ui', workflow: 'ci.yml', job: 'test-vitest', artifact: 'junit-vitest', file: 'vitest.xml' },
  { half: 'reports-tune', repo: 'quantumlib/Cirq', workflow: 'ci-monitoring.yml', job: 'Pytest Ubuntu (3.12)', artifact: 'pytest-ubuntu-report', file: 'pytest-ubuntu-report.xml' },
  { half: 'reports-test', repo: 'Unleash/unleash', workflow: 'build_prs_jest_report.yaml', job: 'build', artifact: 'test-results', file: 'jest-junit.xml' },
];
