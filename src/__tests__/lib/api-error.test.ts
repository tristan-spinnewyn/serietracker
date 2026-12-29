import { describe, it, expect, vi, beforeEach } from 'vitest';
import { apiErrorResponse } from '@/lib/api-error';

describe('apiErrorResponse', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('logs the error with context and returns default 500 JSON response', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    const err = new Error('DB connection refused');

    const res = apiErrorResponse('GET /api/test', err);

    expect(errorSpy).toHaveBeenCalledWith('[GET /api/test]', err);
    expect(res.status).toBe(500);
    expect(await res.json()).toEqual({ error: 'Erreur serveur' });
  });

  it('respects custom status and generic client message', async () => {
    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});

    const res = apiErrorResponse('POST /api/import', 'upstream timeout', {
      status: 502,
      message: 'Service temporairement indisponible',
    });

    expect(errorSpy).toHaveBeenCalledWith('[POST /api/import]', 'upstream timeout');
    expect(res.status).toBe(502);
    expect(await res.json()).toEqual({ error: 'Service temporairement indisponible' });
  });
});
