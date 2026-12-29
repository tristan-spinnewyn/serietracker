// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { renderHook, waitFor, cleanup } from '@testing-library/react';

const { mockApiFetch } = vi.hoisted(() => ({
  mockApiFetch: vi.fn(),
}));

vi.mock('@/lib/fetch', () => ({
  apiFetch: mockApiFetch,
}));

import { useApiQuery } from '@/hooks/use-api-query';

describe('useApiQuery', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  afterEach(() => {
    cleanup();
  });

  it('starts in loading state and resolves with fetched data', async () => {
    let resolveFetch!: (val: { value: string }) => void;
    mockApiFetch.mockReturnValue(new Promise(resolve => { resolveFetch = resolve; }));

    const { result } = renderHook(({ url }) => useApiQuery<{ value: string }>(url), {
      initialProps: { url: '/api/test' },
    });

    expect(result.current).toEqual({ data: null, error: null, loading: true });

    resolveFetch({ value: 'hello' });

    await waitFor(() => {
      expect(result.current.loading).toBe(false);
    });
    expect(result.current).toEqual({ data: { value: 'hello' }, error: null, loading: false });
  });

  it('exposes error message for Error and non-Error rejections', async () => {
    mockApiFetch.mockRejectedValueOnce(new Error('Request failed'));

    const { result, rerender } = renderHook(({ url }) => useApiQuery<{ value: string }>(url), {
      initialProps: { url: '/api/fail-1' },
    });

    await waitFor(() => {
      expect(result.current.error).toBe('Request failed');
    });
    expect(result.current).toEqual({ data: null, error: 'Request failed', loading: false });

    mockApiFetch.mockRejectedValueOnce('raw string failure');
    rerender({ url: '/api/fail-2' });

    await waitFor(() => {
      expect(result.current.error).toBe('raw string failure');
    });
    expect(result.current.loading).toBe(false);
  });

  it('ignores stale responses when URL changes before the previous request resolves', async () => {
    let resolveFirst!: (val: { value: string }) => void;
    let resolveSecond!: (val: { value: string }) => void;

    mockApiFetch
      .mockReturnValueOnce(new Promise(resolve => { resolveFirst = resolve; }))
      .mockReturnValueOnce(new Promise(resolve => { resolveSecond = resolve; }));

    const { result, rerender } = renderHook(({ url }) => useApiQuery<{ value: string }>(url), {
      initialProps: { url: '/api/first' },
    });
    rerender({ url: '/api/second' });

    resolveSecond({ value: 'second' });
    await waitFor(() => {
      expect(result.current.data).toEqual({ value: 'second' });
    });

    // Late resolution of the superseded request must not overwrite newer data
    resolveFirst({ value: 'stale-first' });
    await Promise.resolve();
    expect(result.current).toEqual({ data: { value: 'second' }, error: null, loading: false });
  });

  it('ignores late rejections after unmount', async () => {
    let rejectFetch!: (err: Error) => void;
    mockApiFetch.mockReturnValue(new Promise((_, reject) => { rejectFetch = reject; }));

    const { unmount } = renderHook(() => useApiQuery<{ value: string }>('/api/unmount'));
    unmount();

    rejectFetch(new Error('too late'));
    await Promise.resolve();
  });
});
