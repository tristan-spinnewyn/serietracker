import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockFindUnique,
  mockFindMany,
  mockCreate,
  mockSeasonCreate,
  mockSeasonUpsert,
  mockEpisodeUpsert,
  mockEpisodeCreateMany,
  mockRelationUpsert,
  mockTransaction,
} = vi.hoisted(() => ({
  mockFindUnique: vi.fn(),
  mockFindMany: vi.fn(),
  mockCreate: vi.fn(),
  mockSeasonCreate: vi.fn(),
  mockSeasonUpsert: vi.fn(),
  mockEpisodeUpsert: vi.fn(),
  mockEpisodeCreateMany: vi.fn(),
  mockRelationUpsert: vi.fn(),
  mockTransaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    show: {
      findUnique: mockFindUnique,
      findMany: mockFindMany,
      create: mockCreate,
    },
    season: {
      create: mockSeasonCreate,
      upsert: mockSeasonUpsert,
    },
    episode: {
      upsert: mockEpisodeUpsert,
      createMany: mockEpisodeCreateMany,
    },
    showRelation: {
      upsert: mockRelationUpsert,
    },
    $transaction: mockTransaction,
  },
}));

const mockFetchTmdbDetail = vi.fn();
vi.mock('@/lib/tmdb/client', () => ({
  fetchTmdbDetail: (...args: unknown[]) => mockFetchTmdbDetail(...args),
}));

const mockFetchAnilistDetail = vi.fn();
vi.mock('@/lib/anilist/client', () => ({
  fetchAnilistDetail: (...args: unknown[]) => mockFetchAnilistDetail(...args),
}));

import { importShowFromTmdb, importShowFromAnilist } from '@/lib/sync/import-show';

describe('importShowFromTmdb', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('returns the existing show without calling TMDB when already in DB', async () => {
    const existing = { id: 's1', tmdbId: 100, title: 'Existing' };
    mockFindUnique.mockResolvedValue(existing);

    const result = await importShowFromTmdb(100);
    expect(result).toEqual(existing);
    expect(mockFetchTmdbDetail).not.toHaveBeenCalled();
  });

  it('throws if the show is not found on TMDB', async () => {
    mockFindUnique.mockResolvedValue(null);
    mockFetchTmdbDetail.mockResolvedValue(null);

    await expect(importShowFromTmdb(999)).rejects.toThrow('TMDB 999 introuvable');
  });

  it('imports the show and its seasons/episodes', async () => {
    mockFindUnique.mockResolvedValue(null);
    mockFetchTmdbDetail.mockResolvedValue({
      tmdbId: 100,
      title: 'Breaking Bad',
      originalTitle: 'Breaking Bad',
      status: 'ENDED',
      genre: 'Drame',
      network: 'AMC',
      overview: 'Chimie',
      posterPath: '/p.jpg',
      backdropPath: '/b.jpg',
      year: 2008,
      runtime: 47,
      totalSeasons: 1,
      providers: ['netflix'],
      providerLinks: { netflix: 'https://jw' },
      seasons: [
        {
          number: 1,
          title: 'Saison 1',
          year: 2008,
          posterPath: '/s1.jpg',
          episodes: [
            {
              number: 1,
              title: 'Pilot',
              overview: 'Intro',
              runtime: 58,
              airDate: new Date('2008-01-20'),
              stillPath: '/ep1.jpg',
            },
          ],
        },
      ],
    });

    const createdShow = { id: 'show-new-1', title: 'Breaking Bad' };
    mockCreate.mockResolvedValue(createdShow);
    mockSeasonUpsert.mockResolvedValue({ id: 'season-1' });
    mockEpisodeUpsert.mockResolvedValue({});

    const result = await importShowFromTmdb(100);
    expect(result).toEqual(createdShow);
    expect(mockCreate).toHaveBeenCalled();
    expect(mockSeasonUpsert).toHaveBeenCalled();
    expect(mockEpisodeUpsert).toHaveBeenCalled();
  });

  it('returns the concurrently created show on Prisma P2002 race condition', async () => {
    const concurrentShow = { id: 'show-race', tmdbId: 100, title: 'Breaking Bad' };
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(concurrentShow);
    mockFetchTmdbDetail.mockResolvedValue({
      tmdbId: 100,
      title: 'Breaking Bad',
      originalTitle: 'Breaking Bad',
      status: 'ENDED',
      totalSeasons: 1,
      providers: [],
      providerLinks: {},
      seasons: [],
    });
    mockCreate.mockRejectedValue(Object.assign(new Error('Unique constraint'), { code: 'P2002' }));

    const result = await importShowFromTmdb(100);
    expect(result).toEqual(concurrentShow);
    expect(mockSeasonUpsert).not.toHaveBeenCalled();
  });
});

describe('importShowFromAnilist', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockTransaction.mockResolvedValue([{}, {}]);
  });

  it('returns the existing show immediately without calling AniList', async () => {
    const existing = { id: 'ani-1', anilistId: 50 };
    mockFindUnique.mockResolvedValue(existing);

    const result = await importShowFromAnilist(50);
    expect(result).toEqual(existing);
    expect(mockFetchAnilistDetail).not.toHaveBeenCalled();
  });

  it('throws if the anime is not found on AniList', async () => {
    mockFindUnique.mockResolvedValue(null);
    mockFetchAnilistDetail.mockResolvedValue(null);

    await expect(importShowFromAnilist(9999)).rejects.toThrow('AniList 9999 introuvable');
  });

  it('batch-inserts episodes with createMany and links only already-imported relations without recursive crawling', async () => {
    mockFindUnique.mockResolvedValue(null);
    mockFetchAnilistDetail.mockResolvedValue({
      anilistId: 50,
      title: 'Frieren',
      originalTitle: 'Sousou no Frieren',
      status: 'ENDED',
      genre: 'Fantasy',
      network: 'Madhouse',
      overview: 'Elf story',
      posterPath: '/frieren.jpg',
      backdropPath: '/frieren_b.jpg',
      year: 2023,
      runtime: 24,
      totalSeasons: 1,
      providers: ['crunchyroll'],
      providerLinks: { crunchyroll: 'https://cr' },
      episodes: [
        { number: 1, airDate: new Date('2023-10-01') },
        { number: 2, airDate: new Date('2023-10-08') },
      ],
      relations: [
        { anilistId: 51, relationType: 'SEQUEL' },
        { anilistId: 52, relationType: 'PREQUEL' },
      ],
    });

    const created = { id: 'created-50', anilistId: 50 };
    mockCreate.mockResolvedValue(created);
    mockSeasonCreate.mockResolvedValue({ id: 'season-50' });
    mockEpisodeCreateMany.mockResolvedValue({ count: 2 });
    // Only 51 is already in DB; 52 is NOT in DB and must NOT be recursively imported
    mockFindMany.mockResolvedValue([{ id: 'rel-show-51', anilistId: 51 }]);
    mockRelationUpsert.mockResolvedValue({});

    const res = await importShowFromAnilist(50);

    expect(res).toEqual(created);
    expect(mockFetchAnilistDetail).toHaveBeenCalledTimes(1);
    expect(mockEpisodeUpsert).not.toHaveBeenCalled();
    expect(mockEpisodeCreateMany).toHaveBeenCalledWith({
      data: [
        { seasonId: 'season-50', number: 1, airDate: new Date('2023-10-01') },
        { seasonId: 'season-50', number: 2, airDate: new Date('2023-10-08') },
      ],
      skipDuplicates: true,
    });
    expect(mockFindMany).toHaveBeenCalledWith({
      where: { anilistId: { in: [51, 52] } },
      select: { id: true, anilistId: true },
    });
    // Uses linkShowsBothWays ($transaction with forward + inverse upserts) only for 51
    expect(mockTransaction).toHaveBeenCalledTimes(1);
    expect(mockRelationUpsert).toHaveBeenCalledTimes(2);
    expect(mockRelationUpsert).toHaveBeenCalledWith({
      where: { fromShowId_toShowId: { fromShowId: 'created-50', toShowId: 'rel-show-51' } },
      update: { type: 'SEQUEL' },
      create: { fromShowId: 'created-50', toShowId: 'rel-show-51', type: 'SEQUEL' },
    });
    expect(mockRelationUpsert).toHaveBeenCalledWith({
      where: { fromShowId_toShowId: { fromShowId: 'rel-show-51', toShowId: 'created-50' } },
      update: { type: 'PREQUEL' },
      create: { fromShowId: 'rel-show-51', toShowId: 'created-50', type: 'PREQUEL' },
    });
  });

  it('returns the concurrently created anime on Prisma P2002 race condition', async () => {
    const concurrentShow = { id: 'ani-race', anilistId: 77, title: 'Frieren' };
    mockFindUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(concurrentShow);
    mockFetchAnilistDetail.mockResolvedValue({
      anilistId: 77,
      title: 'Frieren',
      status: 'ENDED',
      totalSeasons: 1,
      providers: [],
      providerLinks: {},
      episodes: [{ number: 1, airDate: null }],
      relations: [],
    });
    mockCreate.mockRejectedValue(Object.assign(new Error('Unique constraint'), { code: 'P2002' }));

    const result = await importShowFromAnilist(77);
    expect(result).toEqual(concurrentShow);
    expect(mockSeasonCreate).not.toHaveBeenCalled();
  });

  it('respects skipRelations=true without querying or linking relations', async () => {
    mockFindUnique.mockResolvedValue(null);
    mockFetchAnilistDetail.mockResolvedValue({
      anilistId: 60,
      title: 'Solo',
      status: 'RETURNING',
      totalSeasons: 1,
      providers: [],
      providerLinks: {},
      episodes: [],
      relations: [{ anilistId: 61, relationType: 'SEQUEL' }],
    });
    mockCreate.mockResolvedValue({ id: 'solo-60' });

    const res = await importShowFromAnilist(60, new Set(), true);
    expect(res).toEqual({ id: 'solo-60' });
    expect(mockFindMany).not.toHaveBeenCalled();
    expect(mockRelationUpsert).not.toHaveBeenCalled();
  });
});
