import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { gql, getLastAnilistError, resetAnilistGqlState } from '@/lib/anilist/gql';

function makeResponse({
  ok = true,
  status = 200,
  headers = {} as Record<string, string>,
  json,
  text,
}: {
  ok?: boolean;
  status?: number;
  headers?: Record<string, string>;
  json?: () => Promise<unknown>;
  text?: () => Promise<string>;
}) {
  return {
    ok,
    status,
    headers: new Headers(headers),
    json: json ?? (async () => ({ data: { ok: true } })),
    text: text ?? (async () => ''),
  } as unknown as Response;
}

describe('AniList GraphQL transport (gql)', () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    vi.restoreAllMocks();
    resetAnilistGqlState();
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void) => {
      fn();
      return 0;
    }) as unknown as typeof setTimeout);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    vi.useRealTimers();
  });

  it('returns data and clears last error on a successful response', async () => {
    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(makeResponse({ ok: false, status: 500, json: async () => ({ errors: [{ message: 'Boom', status: 500 }] }) }))
      .mockResolvedValueOnce(makeResponse({ ok: true, status: 200, json: async () => ({ data: { Media: { id: 1 } } }) }));

    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(getLastAnilistError()).toBe('[500] Boom');

    const data = await gql<{ Media: { id: number } }>('{ Media { id } }', {});
    expect(data).toEqual({ Media: { id: 1 } });
    expect(getLastAnilistError()).toBeNull();
  });

  it('returns null when successful response has no data field', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      makeResponse({ ok: true, status: 200, json: async () => ({}) }),
    );

    expect(await gql('{ Media { id } }', {})).toBeNull();
  });

  it('records stringified non-Error fetch failures', async () => {
    globalThis.fetch = vi.fn().mockRejectedValue('network-down');

    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(getLastAnilistError()).toBe('network-down');
  });

  it('applies proactive backoff when X-RateLimit-Remaining <= 5 and X-RateLimit-Reset is present', async () => {
    const baseTime = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(baseTime);
    const resetSec = Math.floor(baseTime / 1000) + 10; // 10s ahead (< 15s MAX_QUEUE_WAIT_MS)
    const delays: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as unknown as typeof setTimeout);

    globalThis.fetch = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        headers: { 'X-RateLimit-Remaining': '3', 'X-RateLimit-Reset': String(resetSec) },
        json: async () => ({ data: { step: 1 } }),
      }))
      .mockResolvedValueOnce(makeResponse({
        json: async () => ({ data: { step: 2 } }),
      }));

    expect(await gql('{ step }', {})).toEqual({ step: 1 });
    expect(await gql('{ step }', {})).toEqual({ step: 2 });
    // Second call waits until resetSec * 1000 + 500 = 10_500ms
    expect(delays).toContain(10_500);
  });

  it('falls back to res.text() when res.json() throws on non-OK response', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      makeResponse({
        ok: false,
        status: 502,
        json: async () => { throw new SyntaxError('Unexpected token <'); },
        text: async () => '<html>Bad Gateway</html>',
      }),
    );

    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(getLastAnilistError()).toBe('HTTP 502 — <html>Bad Gateway</html>');
  });

  it('uses "(no body)" when both res.json() and res.text() throw', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(
      makeResponse({
        ok: false,
        status: 503,
        json: async () => { throw new Error('json fail'); },
        text: async () => { throw new Error('text fail'); },
      }),
    );

    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(getLastAnilistError()).toBe('HTTP 503 — (no body)');
  });

  it('triggers 5-minute circuit-breaker short-circuit when API is temporarily disabled', async () => {
    const start = 1_700_000_000_000;
    const nowSpy = vi.spyOn(Date, 'now').mockReturnValue(start);

    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        ok: false,
        status: 403,
        json: async () => ({
          errors: [{ message: 'The AniList API has been temporarily disabled due to maintenance.', status: 403 }],
        }),
      }),
    );
    globalThis.fetch = fetchMock;

    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Subsequent call within 5 minutes short-circuits without calling fetch
    nowSpy.mockReturnValue(start + 60_000);
    expect(await gql('{ Media { id } }', {})).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getLastAnilistError()).toContain('temporarily disabled');

    // After 5 minutes cooldown expires, fetch is called again
    nowSpy.mockReturnValue(start + 5 * 60_000 + 1);
    fetchMock.mockResolvedValueOnce(makeResponse({ json: async () => ({ data: { recovered: true } }) }));
    expect(await gql('{ recovered }', {})).toEqual({ recovered: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('retries HTTP 429 using X-RateLimit-Reset header and succeeds', async () => {
    const now = 1_700_000_000_000;
    vi.spyOn(Date, 'now').mockReturnValue(now);
    const resetSec = Math.floor(now / 1000) + 4;
    const delays: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as unknown as typeof setTimeout);

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        ok: false,
        status: 429,
        headers: { 'X-RateLimit-Reset': String(resetSec) },
        json: async () => ({ errors: [{ message: 'Too Many Requests', status: 429 }] }),
      }))
      .mockResolvedValueOnce(makeResponse({
        json: async () => ({ data: { ok: true } }),
      }));
    globalThis.fetch = fetchMock;

    expect(await gql('{ ok }', {})).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(delays).toContain(4500);
  });

  it('retries HTTP 403 using Retry-After header when X-RateLimit-Reset is absent', async () => {
    const delays: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as unknown as typeof setTimeout);

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        ok: false,
        status: 403,
        headers: { 'Retry-After': '3' },
        json: async () => ({ errors: [{ message: 'Cloudflare challenge' }] }),
      }))
      .mockResolvedValueOnce(makeResponse({
        json: async () => ({ data: { ok: true } }),
      }));
    globalThis.fetch = fetchMock;

    expect(await gql('{ ok }', {})).toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(delays).toContain(3000);
  });

  it('uses exponential fallback delay on HTTP 429 without headers and stops after 3 retries', async () => {
    const delays: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as unknown as typeof setTimeout);

    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        ok: false,
        status: 429,
        json: async () => ({ errors: [{ status: 429 }] }),
      }),
    );
    globalThis.fetch = fetchMock;

    expect(await gql('{ ok }', {})).toBeNull();
    // Initial attempt (0) + 3 retries (1, 2, 3) = 4 total calls
    expect(fetchMock).toHaveBeenCalledTimes(4);
    expect(delays).toContain(2000);
    expect(delays).toContain(4000);
    expect(delays).toContain(6000);
    expect(getLastAnilistError()).toBe('[429] (no message)');
  });

  it('retries HTTP 200 responses that contain a GraphQL status 429 error', async () => {
    const delays: number[] = [];
    vi.spyOn(globalThis, 'setTimeout').mockImplementation(((fn: () => void, ms?: number) => {
      delays.push(ms ?? 0);
      fn();
      return 0;
    }) as unknown as typeof setTimeout);

    const fetchMock = vi.fn()
      .mockResolvedValueOnce(makeResponse({
        ok: true,
        status: 200,
        json: async () => ({ errors: [{ message: 'Rate limited', status: 429 }] }),
      }))
      .mockResolvedValueOnce(makeResponse({
        ok: true,
        status: 200,
        json: async () => ({ data: { retried: true } }),
      }));
    globalThis.fetch = fetchMock;

    expect(await gql('{ retried }', {})).toEqual({ retried: true });
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(delays).toContain(60_000);
  });

  it('returns null for HTTP 200 with non-429 GraphQL errors without retrying', async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      makeResponse({
        ok: true,
        status: 200,
        json: async () => ({ errors: [{ message: 'Validation failed', status: 400 }] }),
      }),
    );
    globalThis.fetch = fetchMock;

    expect(await gql('{ bad }', {})).toBeNull();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(getLastAnilistError()).toBe('[400] Validation failed');
  });
});
