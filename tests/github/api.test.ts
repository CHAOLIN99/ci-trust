import { afterEach, expect, test, vi } from 'vitest';
import { githubGet } from '../../src/github/api.ts';

afterEach(() => {
  vi.unstubAllGlobals();
});

function stubFetch(response: Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(() => Promise.resolve(response));
  vi.stubGlobal('fetch', fetch);
  return fetch;
}

test('sends the token to api.github.com and returns the body', async () => {
  const fetch = stubFetch(new Response('body'));
  expect(await githubGet('secret')('/repos/me/app')).toBe('body');
  expect(fetch).toHaveBeenCalledExactlyOnceWith('https://api.github.com/repos/me/app', {
    headers: { Accept: 'application/vnd.github.raw+json', Authorization: 'Bearer secret' },
    signal: expect.any(AbortSignal) as AbortSignal,
  });
});

test('sends no Authorization header without a token', async () => {
  const fetch = stubFetch(new Response('body'));
  await githubGet(undefined)('/repos/me/app');
  expect(fetch.mock.calls[0]?.[1]?.headers).toEqual({ Accept: 'application/vnd.github.raw+json' });
});

test('a malformed token is refused without printing it', async () => {
  const fetch = stubFetch(new Response('body'));
  await expect(githubGet('secret\nx')('/')).rejects.toThrow(/^the GitHub token has characters that are not allowed$/);
  expect(fetch).not.toHaveBeenCalled();
});

test('an error status is an error, not a body', async () => {
  stubFetch(new Response('{"message":"Not Found"}', { status: 404 }));
  await expect(githubGet(undefined)('/repos/me/app')).rejects.toThrow('GitHub answered 404 for /repos/me/app');
});
