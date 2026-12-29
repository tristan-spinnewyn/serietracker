import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockImportShowFromAnilist,
  mockUserShowFindUnique,
  mockUserShowCreate,
  mockUserShowUpdate,
} = vi.hoisted(() => ({
  mockImportShowFromAnilist: vi.fn(),
  mockUserShowFindUnique: vi.fn(),
  mockUserShowCreate: vi.fn(),
  mockUserShowUpdate: vi.fn(),
}));

vi.mock('@/lib/sync/import-show', () => ({
  importShowFromAnilist: mockImportShowFromAnilist,
}));

vi.mock('@/lib/db', () => ({
  db: {
    userShow: {
      findUnique: mockUserShowFindUnique,
      create: mockUserShowCreate,
      update: mockUserShowUpdate,
    },
  },
}));

import { importAnilistLibrary } from '@/lib/services/anilist-library-import';
import type { AnilistListEntry } from '@/lib/anilist/client';

describe('importAnilistLibrary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('imports new shows, converts 0..100 score to 0..5 half-stars, and skips rating when score is 0', async () => {
    mockImportShowFromAnilist
      .mockResolvedValueOnce({ id: 'show-1' })
      .mockResolvedValueOnce({ id: 'show-2' })
      .mockResolvedValueOnce({ id: 'show-3' });
    mockUserShowFindUnique.mockResolvedValue(null);

    const res = await importAnilistLibrary('u1', [
      { anilistId: 1, title: 'Frieren', status: 'COMPLETED', score: 93 }, // 93/20 = 4.65 -> 4.5
      { anilistId: 2, title: 'Dandadan', status: 'REPEATING', score: 0 },
      { anilistId: 3, title: 'UnknownStatus', status: 'CUSTOM_UNKNOWN' as unknown as AnilistListEntry['status'], score: 78 }, // 78/20 = 3.9 -> 4.0
    ]);

    expect(res).toEqual({ imported: 3, skipped: 0, errors: 0 });
    expect(mockUserShowCreate).toHaveBeenNthCalledWith(1, {
      data: { userId: 'u1', showId: 'show-1', status: 'COMPLETED' },
    });
    expect(mockUserShowCreate).toHaveBeenNthCalledWith(2, {
      data: { userId: 'u1', showId: 'show-2', status: 'WATCHING' },
    });
    expect(mockUserShowCreate).toHaveBeenNthCalledWith(3, {
      data: { userId: 'u1', showId: 'show-3', status: 'PLAN_TO_WATCH' },
    });
    expect(mockUserShowUpdate).toHaveBeenCalledTimes(2);
    expect(mockUserShowUpdate).toHaveBeenNthCalledWith(1, {
      where: { userId_showId: { userId: 'u1', showId: 'show-1' } },
      data: { rating: 4.5 },
    });
    expect(mockUserShowUpdate).toHaveBeenNthCalledWith(2, {
      where: { userId_showId: { userId: 'u1', showId: 'show-3' } },
      data: { rating: 4 },
    });
  });

  it('never downgrades a more advanced status on existing shows (e.g. COMPLETED stays COMPLETED when AniList has CURRENT)', async () => {
    mockImportShowFromAnilist.mockResolvedValue({ id: 'show-1' });
    mockUserShowFindUnique.mockResolvedValue({ status: 'COMPLETED' });

    const res = await importAnilistLibrary('u1', [
      { anilistId: 1, title: 'Frieren', status: 'CURRENT', score: 90 },
    ]);

    expect(res).toEqual({ imported: 0, skipped: 1, errors: 0 });
    expect(mockUserShowUpdate).not.toHaveBeenCalled();
    expect(mockUserShowCreate).not.toHaveBeenCalled();
  });

  it('upgrades a less advanced status on existing shows (PLAN_TO_WATCH -> WATCHING)', async () => {
    mockImportShowFromAnilist.mockResolvedValue({ id: 'show-1' });
    mockUserShowFindUnique.mockResolvedValue({ status: 'PLAN_TO_WATCH' });

    const res = await importAnilistLibrary('u1', [
      { anilistId: 1, title: 'Frieren', status: 'CURRENT', score: 80 },
    ]);

    expect(res).toEqual({ imported: 0, skipped: 1, errors: 0 });
    expect(mockUserShowUpdate).toHaveBeenCalledWith({
      where: { userId_showId: { userId: 'u1', showId: 'show-1' } },
      data: { status: 'WATCHING' },
    });
  });

  it('counts errors without aborting remaining entries', async () => {
    mockImportShowFromAnilist
      .mockRejectedValueOnce(new Error('AniList timeout'))
      .mockResolvedValueOnce({ id: 'show-2' });
    mockUserShowFindUnique.mockResolvedValue(null);

    const res = await importAnilistLibrary('u1', [
      { anilistId: 1, title: 'Broken', status: 'CURRENT', score: 50 },
      { anilistId: 2, title: 'Good', status: 'PAUSED', score: 0 },
    ]);

    expect(res).toEqual({ imported: 1, skipped: 0, errors: 1 });
    expect(mockUserShowCreate).toHaveBeenCalledWith({
      data: { userId: 'u1', showId: 'show-2', status: 'PAUSED' },
    });
  });
});
