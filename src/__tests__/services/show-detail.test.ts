import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockShowFindUnique, mockUserEpisodeFindMany } = vi.hoisted(() => ({
  mockShowFindUnique: vi.fn(),
  mockUserEpisodeFindMany: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    show: { findUnique: mockShowFindUnique },
    userEpisode: { findMany: mockUserEpisodeFindMany },
  },
}));

import { getShowDetail } from '@/lib/services/show-detail';

function makeBaseShow(overrides: Record<string, unknown> = {}) {
  return {
    id: 's1',
    title: 'Severance',
    type: 'SERIES',
    status: 'RETURNING',
    year: 2022,
    overview: 'Work/life split',
    tmdbId: 95396,
    anilistId: null,
    posterPath: '/poster.jpg',
    backdropPath: '/backdrop.jpg',
    network: 'Apple TV+',
    genre: 'Sci-Fi',
    runtime: 50,
    totalSeasons: 1,
    providers: ['appletv'],
    providerLinks: { appletv: 'https://tv.apple.com/severance' },
    seasons: [],
    userShows: [],
    relationsFrom: [],
    ...overrides,
  };
}

describe('getShowDetail', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it('returns null when the show does not exist', async () => {
    mockShowFindUnique.mockResolvedValue(null);

    const res = await getShowDetail('missing', 'u1');

    expect(res).toBeNull();
    expect(mockUserEpisodeFindMany).not.toHaveBeenCalled();
  });

  it('returns defaults for an unfollowed show and maps future, null, and aired episodes', async () => {
    const pastDate = new Date('2022-02-18T00:00:00Z');
    const futureDate = new Date('2099-12-31T00:00:00Z');

    mockShowFindUnique.mockResolvedValue(makeBaseShow({
      seasons: [
        {
          id: 'sea1',
          number: 1,
          title: null, // fallback to "Saison 1"
          year: 2022,
          episodes: [
            { id: 'e1', number: 1, title: 'Pilot', runtime: 55, airDate: pastDate },
            { id: 'e2', number: 2, title: null, runtime: null, airDate: null },
            { id: 'e3', number: 3, title: 'Future Ep', runtime: 48, airDate: futureDate },
          ],
        },
      ],
      userShows: [
        {
          userId: 'u2',
          status: 'WATCHING',
          notifyEnabled: true,
          rating: 4,
          user: { id: 'u2', name: 'Tom', color: '#34D399', initials: 'TO' },
        },
      ],
      relationsFrom: [
        {
          type: 'SEQUEL',
          toShow: {
            id: 's2',
            title: 'Severance S2',
            type: 'SERIES',
            year: 2025,
            tmdbId: 95397,
            anilistId: null,
            posterPath: '/s2.jpg',
            status: 'UPCOMING',
          },
        },
      ],
    }));
    mockUserEpisodeFindMany.mockResolvedValue([{ episodeId: 'e1' }]);

    const res = await getShowDetail('s1', 'u1');

    expect(res).not.toBeNull();
    expect(res?.userStatus).toBeNull();
    expect(res?.notifyEnabled).toBe(true);
    expect(res?.userRating).toBeNull();

    expect(res?.seasons[0].title).toBe('Saison 1');
    expect(res?.seasons[0].episodeCount).toBe(3);
    expect(res?.seasons[0].watchedCount).toBe(1);

    const [ep1, ep2, ep3] = res!.seasons[0].episodes;
    expect(ep1).toMatchObject({ title: 'Pilot', runtime: '55 min', watched: true, isNext: false, hasAired: true });
    expect(ep1.airDate).not.toBe('—');
    expect(ep2).toMatchObject({ title: 'Épisode 2', runtime: '—', airDate: '—', watched: false, isNext: true, hasAired: true });
    expect(ep3).toMatchObject({ title: 'Future Ep', runtime: '48 min', watched: false, isNext: false, hasAired: false });

    // nextEp has null title and null airDate
    expect(res?.nextEp).toEqual({
      id: 'e2',
      seasonNumber: 1,
      episodeNumber: 2,
      title: 'Épisode 2',
      airDate: null,
    });

    expect(res?.followers).toEqual([
      { user: { id: 'u2', name: 'Tom', color: '#34D399', initials: 'TO' }, status: 'WATCHING' },
    ]);
    expect(res?.relations).toEqual([
      {
        id: 's2',
        title: 'Severance S2',
        type: 'SERIES',
        year: 2025,
        status: 'UPCOMING',
        posterUrl: 'https://image.tmdb.org/t/p/w500/s2.jpg',
        relationType: 'SEQUEL',
      },
    ]);
  });

  it('returns user metadata and null nextEp when every episode is watched', async () => {
    mockShowFindUnique.mockResolvedValue(makeBaseShow({
      seasons: [
        {
          id: 'sea1',
          number: 1,
          title: 'Book One',
          year: 2022,
          episodes: [
            { id: 'e1', number: 1, title: 'Pilot', runtime: 50, airDate: new Date('2022-02-18T00:00:00Z') },
          ],
        },
      ],
      userShows: [
        {
          userId: 'u1',
          status: 'COMPLETED',
          notifyEnabled: false,
          rating: 4.5,
          user: { id: 'u1', name: 'Léa', color: '#A855F7', initials: 'LE' },
        },
      ],
    }));
    mockUserEpisodeFindMany.mockResolvedValue([{ episodeId: 'e1' }]);

    const res = await getShowDetail('s1', 'u1');

    expect(res?.userStatus).toBe('COMPLETED');
    expect(res?.notifyEnabled).toBe(false);
    expect(res?.userRating).toBe(4.5);
    expect(res?.seasons[0].title).toBe('Book One');
    expect(res?.nextEp).toBeNull();
    expect(res?.followers).toEqual([]);
  });

  it('formats nextEp with explicit title and airDate when present', async () => {
    mockShowFindUnique.mockResolvedValue(makeBaseShow({
      seasons: [
        {
          id: 'sea1',
          number: 1,
          title: 'Saison 1',
          year: 2022,
          episodes: [
            { id: 'e1', number: 1, title: 'Good News About Hell', runtime: 55, airDate: new Date('2022-02-18T12:00:00Z') },
          ],
        },
      ],
    }));
    mockUserEpisodeFindMany.mockResolvedValue([]);

    const res = await getShowDetail('s1', 'u1');

    expect(res?.nextEp?.title).toBe('Good News About Hell');
    expect(res?.nextEp?.airDate).toBeTruthy();
  });
});
