import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';

const db = vi.hoisted(() => ({
  userShow: { findMany: vi.fn() },
  episode: { findMany: vi.fn() },
  userEpisode: { findMany: vi.fn() },
}));

vi.mock('@/lib/db', () => ({ db }));

import { getDashboard } from '@/lib/services/dashboard';

describe('getDashboard', () => {
  const fixedNow = new Date('2026-05-10T12:00:00Z');

  beforeEach(() => {
    vi.resetAllMocks();
    vi.useFakeTimers();
    vi.setSystemTime(fixedNow);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('builds nowCards (with/without airDate, title, and empty seasons), upcomingItems, and timeAgo across all buckets', async () => {
    const watchingRows = [
      {
        show: {
          id: 's1',
          title: 'Show With Date',
          type: 'SERIES',
          genre: 'Drama',
          tmdbId: 10,
          anilistId: null,
          posterPath: '/p1.jpg',
          seasons: [
            {
              number: 1,
              episodes: [
                { id: 'e1', number: 1, title: 'Ep 1', airDate: new Date('2026-05-01T00:00:00Z') },
                { id: 'e2', number: 2, title: null, airDate: new Date('2026-05-12T00:00:00Z') },
              ],
            },
          ],
        },
      },
      {
        show: {
          id: 's2',
          title: 'Show Without Date',
          type: 'ANIME',
          genre: 'Action',
          tmdbId: null,
          anilistId: 20,
          posterPath: 'https://img/p2.jpg',
          seasons: [
            {
              number: 1,
              episodes: [
                { id: 'e3', number: 1, title: 'Opening', airDate: null },
              ],
            },
          ],
        },
      },
      {
        show: {
          id: 's3',
          title: 'Empty Seasons Show',
          type: 'SERIES',
          genre: null,
          tmdbId: null,
          anilistId: null,
          posterPath: null,
          seasons: [],
        },
      },
    ];

    const planRows = [{ id: 'us-plan', show: { id: 's4', title: 'Planned' } }];

    const upcomingEps = [
      {
        number: 3,
        title: 'Big Reveal',
        airDate: new Date('2026-05-13T10:00:00Z'),
        season: { number: 2, show: { id: 's1', title: 'Show With Date', type: 'SERIES' } },
      },
      {
        number: 4,
        title: null,
        airDate: new Date('2026-05-14T10:00:00Z'),
        season: { number: 1, show: { id: 's2', title: 'Show Without Date', type: 'ANIME' } },
      },
    ];

    const makeActivity = (id: string, offsetMs: number, epTitle: string | null) => ({
      id,
      watchedAt: new Date(fixedNow.getTime() - offsetMs),
      user: { name: 'Léa', color: '#A855F7', initials: 'LE' },
      episode: {
        number: 1,
        title: epTitle,
        season: {
          number: 1,
          show: { title: 'Frieren', type: 'ANIME', tmdbId: null, anilistId: 1, posterPath: null },
        },
      },
    });

    const recentActivity = [
      makeActivity('a1', 30 * 1000, 'Pilot'),           // < 60s -> à l'instant
      makeActivity('a2', 15 * 60 * 1000, null),         // < 3600s -> il y a 15 min
      makeActivity('a3', 4 * 3600 * 1000, 'Journey'),   // < 86400s -> il y a 4 h
      makeActivity('a4', 3 * 86400 * 1000, 'Finale'),   // >= 86400s -> il y a 3 j
    ];

    db.userShow.findMany
      .mockResolvedValueOnce(watchingRows)
      .mockResolvedValueOnce(planRows);
    db.episode.findMany.mockResolvedValue(upcomingEps);
    db.userEpisode.findMany
      .mockResolvedValueOnce(recentActivity)
      .mockResolvedValueOnce([{ episodeId: 'e1' }]);

    const res = await getDashboard('u1');

    expect(res.planRows).toEqual(planRows);
    expect(res.nowCards).toHaveLength(3);

    // Show 1: e1 watched, nextEp is e2 (fallback title, formatted airDate)
    expect(res.nowCards[0].watchedCount).toBe(1);
    expect(res.nowCards[0].totalEps).toBe(2);
    expect(res.nowCards[0].nextEp?.title).toBe('Épisode 2');
    expect(res.nowCards[0].nextEp?.date).not.toBe('');

    // Show 2: e3 has explicit title and null airDate -> date is ''
    expect(res.nowCards[1].nextEp).toEqual({ s: 1, e: 1, title: 'Opening', date: '' });

    // Show 3: empty seasons -> nextEp is null
    expect(res.nowCards[2].nextEp).toBeNull();
    expect(res.nowCards[2].totalEps).toBe(0);

    // Upcoming items
    expect(res.upcomingItems).toHaveLength(2);
    expect(res.upcomingItems[0]).toMatchObject({ ep: 'S2 · E3', epTitle: 'Big Reveal', notify: true });
    expect(res.upcomingItems[1]).toMatchObject({ ep: 'S1 · E4', epTitle: '', notify: true });

    // Activity entries & timeAgo buckets
    expect(res.activityEntries.map(a => a.when)).toEqual([
      "à l'instant",
      'il y a 15 min',
      'il y a 4 h',
      'il y a 3 j',
    ]);
    expect(res.activityEntries[0].detail).toBe('S1 · E1 — Pilot');
    expect(res.activityEntries[1].detail).toBe('S1 · E1');
  });

  it('orders seasons and episodes ascending and bounds watched userEpisode query to watching shows', async () => {
    db.userShow.findMany
      .mockResolvedValueOnce([
        {
          id: 'us1',
          show: {
            id: 'show-1',
            title: 'Frieren',
            type: 'ANIME',
            genre: 'Fantasy',
            tmdbId: null,
            anilistId: 1,
            posterPath: '/f.jpg',
            seasons: [
              {
                number: 1,
                episodes: [
                  { id: 'ep-1', number: 1, title: 'Ep 1', airDate: null },
                  { id: 'ep-2', number: 2, title: 'Ep 2', airDate: null },
                ],
              },
            ],
          },
        },
      ])
      .mockResolvedValueOnce([]);
    db.episode.findMany.mockResolvedValueOnce([]);
    db.userEpisode.findMany
      .mockResolvedValueOnce([]) // recentActivity
      .mockResolvedValueOnce([{ episodeId: 'ep-1' }]); // watchedEps

    const res = await getDashboard('u1');

    expect(db.userShow.findMany).toHaveBeenNthCalledWith(1, expect.objectContaining({
      include: {
        show: {
          include: {
            seasons: expect.objectContaining({
              orderBy: { number: 'asc' },
              include: {
                episodes: expect.objectContaining({
                  orderBy: { number: 'asc' },
                }),
              },
            }),
          },
        },
      },
    }));

    expect(db.userEpisode.findMany).toHaveBeenNthCalledWith(2, {
      where: { userId: 'u1', episode: { season: { showId: { in: ['show-1'] } } } },
      select: { episodeId: true },
    });
    expect(res.nowCards[0].watchedCount).toBe(1);
    expect(res.nowCards[0].nextEp?.e).toBe(2);
  });

  it('skips the watched userEpisode query when the user has no watching shows', async () => {
    db.userShow.findMany
      .mockResolvedValueOnce([]) // watchingRows
      .mockResolvedValueOnce([]); // planRows
    db.episode.findMany.mockResolvedValueOnce([]);
    db.userEpisode.findMany.mockResolvedValueOnce([]); // recentActivity only

    const res = await getDashboard('u1');

    expect(res.nowCards).toEqual([]);
    expect(db.userEpisode.findMany).toHaveBeenCalledTimes(1);
  });
});
