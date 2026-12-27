import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig } from 'rolldown';

export default defineConfig({
  input: 'src/action-main.ts',
  platform: 'node',
  output: { file: 'dist/action.js', format: 'esm' },
  plugins: [{
    name: 'licenses',
    // The bundle holds copies of packages whose licenses ask for their text to come along.
    generateBundle() {
      const packages = new Set([...this.getModuleIds()].filter((id) => id.includes('node_modules')).map(packageFolder));
      const texts = [...packages].map(licenseText).sort();
      this.emitFile({ type: 'asset', fileName: 'LICENSES.txt', source: texts.join('\n') });
    },
  }],
});

function packageFolder(file: string): string {
  let folder = dirname(file);
  while (!/node_modules\/(@[^/]+\/)?[^/@]+$/.test(folder)) folder = dirname(folder);
  return folder;
}

function licenseText(folder: string): string {
  const about: unknown = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const { name, version, license, author } = about as Record<string, unknown>;
  const file = readdirSync(folder).find((entry) => /^licen[cs]e/i.test(entry));
  // Some packages name their license only in package.json.
  const text = file === undefined ? `${String(license)}, by ${JSON.stringify(author)}\n` : readFileSync(join(folder, file), 'utf8');
  return `${String(name)} ${String(version)}\n\n${text}`;
}
