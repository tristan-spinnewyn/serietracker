import { describe, it, expect, vi } from 'vitest';

type ProxyCallback = (req: { nextUrl: { pathname: string }; url: string; auth: unknown }) => Response;

const { getCallback, setCallback } = vi.hoisted(() => {
  let cb: ProxyCallback | null = null;
  return {
    getCallback: () => cb!,
    setCallback: (fn: ProxyCallback) => { cb = fn; },
  };
});

vi.mock('next-auth', () => ({
  default: vi.fn(() => ({
    auth: vi.fn((fn) => {
      setCallback(fn);
      return fn;
    }),
  })),
}));

import { config } from '@/proxy';

describe('proxy middleware', () => {
  it('exporte la configuration matcher attendue', () => {
    expect(config.matcher).toBeDefined();
    expect(config.matcher[0]).toContain('_next/static');
  });

  it('excludes sw.js, svg, and png assets in the matcher while matching app routes', () => {
    const matcherRegex = new RegExp(`^${config.matcher[0]}$`);
    expect(matcherRegex.test('/sw.js')).toBe(false);
    expect(matcherRegex.test('/next.svg')).toBe(false);
    expect(matcherRegex.test('/icons/logo.svg')).toBe(false);
    expect(matcherRegex.test('/icon.png')).toBe(false);
    expect(matcherRegex.test('/favicon.ico')).toBe(false);
    expect(matcherRegex.test('/_next/static/chunk.js')).toBe(false);

    expect(matcherRegex.test('/dashboard')).toBe(true);
    expect(matcherRegex.test('/api/shows')).toBe(true);
    expect(matcherRegex.test('/sw.json')).toBe(true);
  });

  it('laisse passer les routes publiques sans authentification', () => {
    const middlewareCallback = getCallback();
    const publicPaths = ['/login', '/register', '/api/auth/providers', '/api/health', '/api/cron/sync-shows'];
    for (const pathname of publicPaths) {
      const req = {
        nextUrl: { pathname },
        url: `https://example.com${pathname}`,
        auth: null,
      };
      const res = middlewareCallback(req);
      expect(res.status).not.toBe(401);
      expect(res.headers.get('location')).toBeNull();
    }
  });

  it('does not treat prefix-colliding paths as public routes', async () => {
    const middlewareCallback = getCallback();

    for (const pathname of ['/login-admin', '/register-invite']) {
      const res = middlewareCallback({
        nextUrl: { pathname },
        url: `https://example.com${pathname}`,
        auth: null,
      });
      expect(res.status).toBe(307);
      expect(res.headers.get('location')).toContain(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
    }

    for (const pathname of ['/api/authz', '/api/healthcheck', '/api/cronjob']) {
      const res = middlewareCallback({
        nextUrl: { pathname },
        url: `https://example.com${pathname}`,
        auth: null,
      });
      expect(res.status).toBe(401);
      expect(await res.json()).toEqual({ error: 'Unauthorized' });
    }
  });

  it('renvoie JSON 401 pour les routes /api/ non authentifiées', async () => {
    const middlewareCallback = getCallback();
    const req = {
      nextUrl: { pathname: '/api/shows/search' },
      url: 'https://example.com/api/shows/search',
      auth: null,
    };
    const res = middlewareCallback(req);
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body).toEqual({ error: 'Unauthorized' });
  });

  it('redirige vers /login avec callbackUrl pour les pages non authentifiées', () => {
    const middlewareCallback = getCallback();
    const req = {
      nextUrl: { pathname: '/dashboard' },
      url: 'https://example.com/dashboard',
      auth: null,
    };
    const res = middlewareCallback(req);
    expect(res.status).toBe(307);
    const location = res.headers.get('location');
    expect(location).toContain('/login?callbackUrl=%2Fdashboard');
  });

  it('laisse passer les requêtes privées quand l\'utilisateur est authentifié', () => {
    const middlewareCallback = getCallback();
    const req = {
      nextUrl: { pathname: '/dashboard' },
      url: 'https://example.com/dashboard',
      auth: { user: { id: 'u1' } },
    };
    const res = middlewareCallback(req);
    expect(res.status).toBe(200);
  });
});
