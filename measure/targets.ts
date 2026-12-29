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
