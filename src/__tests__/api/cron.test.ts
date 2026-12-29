import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NextRequest } from 'next/server';

const {
  mockShowFindMany,
  mockSyncLogCreate,
  mockEpisodeFindMany,
  mockNotificationCreateMany,
  mockNotificationFindMany,
  mockSyncShow,
  mockBatchSyncAnilistShows,
  mockSendPushToUser,
} = vi.hoisted(() => ({
  mockShowFindMany: vi.fn(),
  mockSyncLogCreate: vi.fn(),
  mockEpisodeFindMany: vi.fn(),
  mockNotificationCreateMany: vi.fn(),
  mockNotificationFindMany: vi.fn(),
  mockSyncShow: vi.fn(),
  mockBatchSyncAnilistShows: vi.fn(),
  mockSendPushToUser: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    show: { findMany: mockShowFindMany },
    syncLog: { create: mockSyncLogCreate },
    episode: { findMany: mockEpisodeFindMany },
    notification: {
      createMany: mockNotificationCreateMany,
      findMany: mockNotificationFindMany,
    },
  },
}));

vi.mock('@/lib/sync/sync-show', () => ({
  syncShow: mockSyncShow,
  batchSyncAnilistShows: mockBatchSyncAnilistShows,
}));

vi.mock('@/lib/notifications/push', () => ({
  sendPushToUser: mockSendPushToUser,
}));

import { POST as syncShowsPost } from '@/app/api/cron/sync-shows/route';
import { POST as sendNotifsPost } from '@/app/api/cron/send-notifications/route';

describe('Cron API routes', () => {
  const originalEnv = { ...process.env };

  beforeEach(() => {
    vi.clearAllMocks();
    process.env = { ...originalEnv, CRON_SECRET: 'super-secret' };
  });

  afterEach(() => {
    process.env = originalEnv;
  });

  describe('/api/cron/sync-shows', () => {
    it('renvoie 401 si le header Authorization est invalide', async () => {
      const req = new NextRequest('http://localhost/api/cron/sync-shows', {
        method: 'POST',
        headers: { authorization: 'Bearer bad-secret' },
      });
      const res = await syncShowsPost(req);
      expect(res.status).toBe(401);
    });

    it('exécute les synchronisations TMDB et AniList avec token valide', async () => {
      mockShowFindMany
        .mockResolvedValueOnce([{ id: 'tmdb-1', tmdbId: 10, anilistId: null }]) // TMDB
        .mockResolvedValueOnce([{ id: 'ani-1', tmdbId: null, anilistId: 20 }]); // AniList

      mockBatchSyncAnilistShows.mockResolvedValue({ synced: 1, errors: 0 });
      mockSyncShow.mockResolvedValue(undefined);
      mockSyncLogCreate.mockResolvedValue({});

      const req = new NextRequest('http://localhost/api/cron/sync-shows', {
        method: 'POST',
        headers: { authorization: 'Bearer super-secret' },
      });

      const res = await syncShowsPost(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.synced).toBe(2);
      expect(body.errors).toBe(0);
      expect(mockSyncLogCreate).toHaveBeenCalled();
    });
  });

  it.each([
    ['sync-shows', syncShowsPost],
    ['send-notifications', sendNotifsPost],
  ])('/api/cron/%s returns 401 for "Bearer undefined" when CRON_SECRET is unset', async (name, post) => {
    delete process.env.CRON_SECRET;
    const req = new NextRequest(`http://localhost/api/cron/${name}`, {
      method: 'POST',
      headers: { authorization: 'Bearer undefined' },
    });
    const res = await post(req);
    expect(res.status).toBe(401);
  });

  describe('/api/cron/send-notifications', () => {
    it('renvoie 401 si token manquant', async () => {
      const req = new NextRequest('http://localhost/api/cron/send-notifications', { method: 'POST' });
      const res = await sendNotifsPost(req);
      expect(res.status).toBe(401);
    });

    it('envoie des notifications pour aujourd\'hui et demain avec déduplication', async () => {
      // today's episodes
      mockEpisodeFindMany.mockResolvedValueOnce([
        {
          id: 'ep-today',
          number: 5,
          title: 'Le grand départ',
          season: {
            number: 1,
            show: {
              id: 's1',
              title: 'Série A',
              userShows: [{ userId: 'u1' }],
            },
          },
        },
      ]);

      // tomorrow's episodes
      mockEpisodeFindMany.mockResolvedValueOnce([
        {
          id: 'ep-tomorrow',
          number: 6,
          season: {
            number: 1,
            show: {
              id: 's2',
              title: 'Série B',
              userShows: [{ userId: 'u1' }],
            },
          },
        },
      ]);

      // deduplication check: none sent yet today
      mockNotificationFindMany.mockResolvedValue([]);
      mockNotificationCreateMany.mockResolvedValue({ count: 2 });
      mockSendPushToUser.mockResolvedValue({});

      const req = new NextRequest('http://localhost/api/cron/send-notifications', {
        method: 'POST',
        headers: { authorization: 'Bearer super-secret' },
      });

      const res = await sendNotifsPost(req);
      expect(res.status).toBe(200);
      const body = await res.json();
      expect(body.sent).toBe(2);
      expect(mockNotificationCreateMany).toHaveBeenCalledTimes(1);
      // notifyUsers batches into a single push per user
      expect(mockSendPushToUser).toHaveBeenCalledTimes(1);
    });

    it('deduplicates NEW_EPISODE on rerun and still notifies both episodes of a double-episode premiere tomorrow', async () => {
      mockEpisodeFindMany.mockResolvedValueOnce([
        {
          id: 'ep-today',
          number: 5,
          title: 'Le grand départ',
          season: { number: 1, show: { id: 's1', title: 'Série A', userShows: [{ userId: 'u1' }] } },
        },
      ]);
      mockEpisodeFindMany.mockResolvedValueOnce([
        {
          id: 'ep-tom-1',
          number: 1,
          title: 'Part 1',
          season: { number: 2, show: { id: 's2', title: 'Série B', userShows: [{ userId: 'u1' }] } },
        },
        {
          id: 'ep-tom-2',
          number: 2,
          title: 'Part 2',
          season: { number: 2, show: { id: 's2', title: 'Série B', userShows: [{ userId: 'u1' }] } },
        },
      ]);

      // Today's NEW_EPISODE and tomorrow's E1 were already sent earlier today; tomorrow's E2 was not
      mockNotificationFindMany.mockResolvedValue([
        {
          userId: 'u1',
          showId: 's1',
          type: 'NEW_EPISODE',
          body: "S1 · E5 — Le grand départ sort aujourd'hui",
        },
        {
          userId: 'u1',
          showId: 's2',
          type: 'EPISODE_TOMORROW',
          body: 'S2 · E1 sort demain',
        },
      ]);
      mockNotificationCreateMany.mockResolvedValue({ count: 1 });
      mockSendPushToUser.mockResolvedValue({});

      const req = new NextRequest('http://localhost/api/cron/send-notifications', {
        method: 'POST',
        headers: { authorization: 'Bearer super-secret' },
      });

      const res = await sendNotifsPost(req);
      expect(res.status).toBe(200);
      expect(await res.json()).toEqual({ sent: 1 });
      expect(mockNotificationCreateMany).toHaveBeenCalledWith({
        data: [
          expect.objectContaining({
            userId: 'u1',
            showId: 's2',
            type: 'EPISODE_TOMORROW',
            body: 'S2 · E2 sort demain',
          }),
        ],
      });
    });
  });
});
