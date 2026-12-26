import { configDefaults, defineConfig } from 'vitest/config';

// The defaults mark failed tests on the PR; naming a reporter on the command line would drop that.
export default defineConfig({
  test: { reporters: [...configDefaults.reporters, 'junit'], outputFile: { junit: 'junit.xml' } },
});
