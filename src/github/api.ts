import type { Get } from './run.ts';

export function githubGet(token: string | undefined): Get {
  return async (path) => {
    // fetch would put the whole token in its error message.
    if (token && !/^[!-~]+$/.test(token)) throw new Error('the GitHub token has characters that are not allowed');
    const response = await fetch(`https://api.github.com${path}`, {
      headers: {
        // JSON for runs and jobs, the plain text for a file.
        Accept: 'application/vnd.github.raw+json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`GitHub answered ${String(response.status)} for ${path}`);
    return response.text();
  };
}
