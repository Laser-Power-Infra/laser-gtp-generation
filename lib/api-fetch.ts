// Browser-side helpers for calling the app's own API routes.

type ClerkGlobal = { session?: { getToken(options: { skipCache: boolean }): Promise<string | null> } | null };

/**
 * fetch() for /api routes. The login token lasts about a minute and is renewed in the
 * background; a tab that was asleep can send a stale one and get 401. Renew it and try once more.
 */
export async function apiFetch(url: string, init?: RequestInit): Promise<Response> {
  const res = await fetch(url, init);
  if (res.status !== 401) return res;

  const clerk = (window as unknown as { Clerk?: ClerkGlobal }).Clerk;
  const renewed = await clerk?.session?.getToken({ skipCache: true }).then(Boolean, () => false);
  return renewed ? fetch(url, init) : res;
}

/** The message of a failed API response: its JSON `error` field, and never a page of HTML. */
export async function apiError(res: Response): Promise<string> {
  const text = await res.text().catch(() => "");
  try {
    const error = JSON.parse(text)?.error;
    if (typeof error === "string" && error) return error;
  } catch {
    // not JSON
  }
  return text && !text.trimStart().startsWith("<") ? text.slice(0, 300) : `Request failed (${res.status})`;
}
