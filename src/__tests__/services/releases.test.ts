import { describe, it, expect, vi, beforeEach } from 'vitest';

const { mockGql, mockShowFindMany, mockUserShowFindMany } = vi.hoisted(() => ({
  mockGql: vi.fn(),
  mockShowFindMany: vi.fn(),
  mockUserShowFindMany: vi.fn(),
}));

vi.mock('@/lib/anilist/gql', () => ({ gql: mockGql }));
vi.mock('@/lib/db', () => ({
  db: {
    show: { findMany: mockShowFindMany },
    userShow: { findMany: mockUserShowFindMany },
  },
}));

import { getReleases } from '@/lib/services/releases';
import { currentAnimeSeason } from '@/lib/anilist/search-filters';

describe('releases service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockShowFindMany.mockResolvedValue([]);
    mockUserShowFindMany.mockResolvedValue([]);
  });

  it('routes AniList airing anime queries through the shared gql() client with currentAnimeSeason()', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    mockGql.mockResolvedValue({
      Page: {
        media: [
          {
            id: 900,
            title: { english: 'Dandadan', romaji: 'Dandadan' },
            coverImage: { large: 'https://img/d.jpg' },
            bannerImage: null,
            genres: ['Action', 'Comedy'],
            averageScore: 86,
            episodes: 12,
            status: 'RELEASING',
            description: '<b>Aliens</b>',
            startDate: { year: 2026, month: 10, day: 4 },
            nextAiringEpisode: { episode: 2, airingAt: 1791000000 },
          },
        ],
      },
    });

    const expectedSeason = currentAnimeSeason();
    const res = await getReleases('u1', 'anime');

    expect(mockGql).toHaveBeenCalledWith(
      expect.stringContaining('season: $season'),
      { season: expectedSeason.season, year: expectedSeason.seasonYear },
    );
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(res.anime).toHaveLength(1);
    expect(res.anime[0].title).toBe('Dandadan');
    expect(res.anime[0].overview).toBe('Aliens');
  });

  it('returns an empty anime list when gql() returns null (rate-limited or API disabled)', async () => {
    mockGql.mockResolvedValue(null);

    const res = await getReleases('u1', 'anime');

    expect(res.anime).toEqual([]);
  });
});
