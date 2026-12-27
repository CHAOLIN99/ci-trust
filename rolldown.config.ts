import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { defineConfig } from 'rolldown';

const MIT = `Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
`;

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
  if (file === undefined && license !== 'MIT') throw new Error(`${folder} has no license file`);
  // Some packages name their license only in package.json.
  const text = file === undefined ? `MIT License\n\nCopyright (c) ${JSON.stringify(author)}\n\n${MIT}` : readFileSync(join(folder, file), 'utf8');
  return `${String(name)} ${String(version)}\n\n${text}`;
}
