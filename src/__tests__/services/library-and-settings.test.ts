import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockUserShowFindMany,
  mockUserEpisodeFindMany,
  mockEpisodeFindMany,
  mockShowFindMany,
  mockUserFindUniqueOrThrow,
} = vi.hoisted(() => ({
  mockUserShowFindMany: vi.fn(),
  mockUserEpisodeFindMany: vi.fn(),
  mockEpisodeFindMany: vi.fn(),
  mockShowFindMany: vi.fn(),
  mockUserFindUniqueOrThrow: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    user: { findUniqueOrThrow: mockUserFindUniqueOrThrow },
    userShow: { findMany: mockUserShowFindMany },
    userEpisode: { findMany: mockUserEpisodeFindMany },
    episode: { findMany: mockEpisodeFindMany },
    show: { findMany: mockShowFindMany },
  },
}));

import { getCompletedShows, getLibrary } from '@/lib/services/library';
import { getFinishedShows } from '@/lib/services/finished-shows';
import { getUserSettings } from '@/lib/services/user-settings';

describe('getLibrary', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('bounds userEpisode.findMany to fetched showIds', async () => {
    mockUserShowFindMany.mockResolvedValue([
      {
        status: 'WATCHING',
        rating: 4.5,
        show: { id: 's1', type: 'ANIME', seasons: [{ _count: { episodes: 2 } }] },
      },
    ]);
    mockUserEpisodeFindMany.mockResolvedValue([{ episodeId: 'ep1' }]);
    mockEpisodeFindMany.mockResolvedValue([
      { id: 'ep1', season: { showId: 's1' } },
      { id: 'ep2', season: { showId: 's1' } },
    ]);

    const res = await getLibrary('u1', {});

    expect(mockUserEpisodeFindMany).toHaveBeenCalledWith({
      where: { userId: 'u1', episode: { season: { showId: { in: ['s1'] } } } },
      select: { episodeId: true },
    });
    expect(res.cards[0].watchedCount).toBe(1);
    expect(res.cards[0].totalEps).toBe(2);
  });

  it('skips userEpisode and episode queries when userShows is empty', async () => {
    mockUserShowFindMany.mockResolvedValue([]);

    const res = await getLibrary('u1', {});

    expect(res.cards).toEqual([]);
    expect(mockUserEpisodeFindMany).not.toHaveBeenCalled();
    expect(mockEpisodeFindMany).not.toHaveBeenCalled();
  });
});

describe('getFinishedShows', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('bounds userEpisode.findMany to followed finished showIds', async () => {
    mockUserShowFindMany
      .mockResolvedValueOnce([
        { show: { id: 'a1', type: 'ANIME', runtime: 24, seasons: [{ episodes: [{ id: 'ep1' }, { id: 'ep2' }] }] } },
      ])
      .mockResolvedValueOnce([
        { show: { id: 's1', type: 'SERIES', runtime: 45, seasons: [{ episodes: [{ id: 'ep3' }] }] } },
      ]);
    mockShowFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mockUserEpisodeFindMany.mockResolvedValueOnce([{ episodeId: 'ep1' }]);

    const res = await getFinishedShows('u1');

    expect(mockUserEpisodeFindMany).toHaveBeenCalledWith({
      where: { userId: 'u1', episode: { season: { showId: { in: ['a1', 's1'] } } } },
      select: { episodeId: true },
    });
    expect(res.following[0].watched).toBe(1);
    expect(res.followingSeries[0].watched).toBe(0);
  });

  it('skips userEpisode.findMany when user follows no finished shows', async () => {
    mockUserShowFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);
    mockShowFindMany.mockResolvedValueOnce([]).mockResolvedValueOnce([]);

    const res = await getFinishedShows('u1');

    expect(res.following).toEqual([]);
    expect(res.followingSeries).toEqual([]);
    expect(mockUserEpisodeFindMany).not.toHaveBeenCalled();
  });
});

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
