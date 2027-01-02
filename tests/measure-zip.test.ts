import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { zipReader } from '../measure/zip.ts';

let folder: string;
let zip: Buffer<ArrayBuffer>;

beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'zip-test-'));
  execFileSync('zip', ['-q', join(folder, 'a.zip'), 'junit.xml', 'workflow.yml'], { cwd: resolve('tests/fixtures/healthy-jest') });
  zip = readFileSync(join(folder, 'a.zip'));
  rmSync(join(folder, 'a.zip'));
  vi.stubEnv('TMPDIR', folder);
});

afterEach(() => {
  rmSync(folder, { recursive: true });
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

test.each([
  ['junit.xml', { status: 'read', total: 20, executed: 19, failed: 0 }],
  ['workflow.yml', { status: 'unreadable' }],
  ['other.xml', { status: 'missing' }],
])('reads %s from the zip and leaves no file behind', async (file, report) => {
  const get = vi.fn(() => Promise.resolve(new Response(zip)));
  vi.stubGlobal('fetch', get);
  expect(await zipReader('secret')('/zip', file)).toMatchObject(report);
  expect(get).toHaveBeenCalledWith('https://api.github.com/zip', expect.objectContaining({ headers: { Authorization: 'Bearer secret' } }));
  expect(readdirSync(folder)).toEqual([]);
});

test('stops before the downloads pass 100 MB', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response(Buffer.alloc(50_000_000))));
  const read = zipReader('secret');
  await expect(read('/zip', 'junit.xml')).rejects.toThrow('unzip');
  await expect(read('/zip', 'junit.xml')).rejects.toThrow('unzip');
  await expect(read('/zip', 'junit.xml')).rejects.toThrow('more than 100000000 bytes of reports');
});

test('an answer that is not a zip is an error, not a missing report', async () => {
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('no', { status: 403 })));
  await expect(zipReader('secret')('/zip', 'junit.xml')).rejects.toThrow('GitHub answered 403 for /zip');
  vi.stubGlobal('fetch', () => Promise.resolve(new Response('no')));
  await expect(zipReader('secret')('/zip', 'junit.xml')).rejects.toThrow('unzip');
  expect(readdirSync(folder)).toEqual([]);
});
