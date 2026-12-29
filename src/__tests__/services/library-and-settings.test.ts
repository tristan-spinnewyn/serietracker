import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockUserShowFindMany, mockUserEpisodeFindMany, mockUserFindUniqueOrThrow } = vi.hoisted(() => ({
  mockUserShowFindMany: vi.fn(),
  mockUserEpisodeFindMany: vi.fn(),
  mockUserFindUniqueOrThrow: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    user: { findUniqueOrThrow: mockUserFindUniqueOrThrow },
    userShow: { findMany: mockUserShowFindMany },
    userEpisode: { findMany: mockUserEpisodeFindMany },
  },
}));

import { getCompletedShows } from '@/lib/services/library';
import { getUserSettings } from '@/lib/services/user-settings';

describe('getCompletedShows', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('keeps total animeCount and seriesCount across all completed shows when filtered by type', async () => {
    // First query: filtered completed shows (ANIME only)
    mockUserShowFindMany
      .mockResolvedValueOnce([
        {
          id: 'us1',
          rating: 5,
          show: { id: 's1', title: 'Frieren', type: 'ANIME', runtime: 24, seasons: [{ _count: { episodes: 28 } }] },
        },
      ])
      // Second query: unfiltered completed counts (both ANIME and SERIES)
      .mockResolvedValueOnce([
        { show: { type: 'ANIME' } },
        { show: { type: 'SERIES' } },
        { show: { type: 'SERIES' } },
      ]);

    const res = await getCompletedShows('u1', 'ANIME');

    expect(res.rows).toHaveLength(1);
    expect(res.animeCount).toBe(1);
    expect(res.seriesCount).toBe(2);
  });
});

describe('getUserSettings', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('splits genres separated by middle dots (" · ") and commas into distinct topGenres entries', async () => {
    mockUserFindUniqueOrThrow.mockResolvedValue({
      id: 'u1',
      name: 'Shin',
      email: 'shin@example.com',
      color: '#A855F7',
      initials: 'SH',
      platforms: [],
      createdAt: new Date('2025-01-01T00:00:00Z'),
    });
    mockUserEpisodeFindMany.mockResolvedValue([]);
    mockUserShowFindMany.mockResolvedValue([
      { status: 'COMPLETED', rating: 5, show: { genre: 'Action · Drame · Fantasy' } },
      { status: 'WATCHING', rating: null, show: { genre: 'Drame, Sci-Fi' } },
    ]);

    const { stats } = await getUserSettings('u1');

    expect(stats.avgRating).toBe(5);
    expect(stats.topGenres[0]).toEqual({ genre: 'Drame', count: 2 });
    expect(stats.topGenres.map(g => g.genre)).toContain('Action');
    expect(stats.topGenres.map(g => g.genre)).toContain('Fantasy');
    expect(stats.topGenres.map(g => g.genre)).toContain('Sci-Fi');
  });
});
