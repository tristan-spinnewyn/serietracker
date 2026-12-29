import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockUserShowFindMany,
  mockUserShowUpsert,
  mockShowFindMany,
  mockNotificationFindFirst,
  mockNotifyUsers,
  mockImportShowFromAnilist,
} = vi.hoisted(() => ({
  mockUserShowFindMany: vi.fn(),
  mockUserShowUpsert: vi.fn(),
  mockShowFindMany: vi.fn(),
  mockNotificationFindFirst: vi.fn(),
  mockNotifyUsers: vi.fn(),
  mockImportShowFromAnilist: vi.fn(),
}));

vi.mock('@/lib/db', () => ({
  db: {
    userShow: {
      findMany: mockUserShowFindMany,
      upsert: mockUserShowUpsert,
    },
    show: {
      findMany: mockShowFindMany,
    },
    notification: {
      findFirst: mockNotificationFindFirst,
    },
  },
}));

vi.mock('@/lib/notifications/notify', () => ({
  notifyUsers: mockNotifyUsers,
}));

vi.mock('@/lib/sync/import-show', () => ({
  importShowFromAnilist: mockImportShowFromAnilist,
}));

import { notifyChanges, checkAndNotifySequels } from '@/lib/sync/show-notifications';
import type { AnilistPayload } from '@/lib/sync/anilist-show-sync';

describe('show-notifications', () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  describe('notifyChanges', () => {
    it('does nothing when there are no subscribers with notifications enabled', async () => {
      mockUserShowFindMany.mockResolvedValue([]);

      await notifyChanges('s1', 'Severance', 'ENDED', 'RETURNING', 1, 2);

      expect(mockNotifyUsers).not.toHaveBeenCalled();
    });

    it('sends singular NEW_SEASON notification when totalSeasons increases by 1', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);

      await notifyChanges('s1', 'Severance', 'RETURNING', 'RETURNING', 1, 2);

      expect(mockNotifyUsers).toHaveBeenCalledWith([
        { userId: 'u1', type: 'NEW_SEASON', title: 'Severance', body: 'Saison 2 disponible', showId: 's1' },
        { userId: 'u2', type: 'NEW_SEASON', title: 'Severance', body: 'Saison 2 disponible', showId: 's1' },
      ]);
    });

    it('sends plural NEW_SEASON notification when totalSeasons increases by more than 1', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);

      await notifyChanges('s1', 'Doctor Who', 'RETURNING', 'RETURNING', 2, 5);

      expect(mockNotifyUsers).toHaveBeenCalledWith([
        {
          userId: 'u1',
          type: 'NEW_SEASON',
          title: 'Doctor Who',
          body: "3 nouvelles saisons disponibles (jusqu'à S5)",
          showId: 's1',
        },
      ]);
    });

    it.each(['ENDED', 'CANCELED', 'IN_PRODUCTION'] as const)(
      'sends SHOW_RETURNING notification when status changes from %s to RETURNING',
      async (prevStatus) => {
        mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);

        await notifyChanges('s1', 'Futurama', prevStatus, 'RETURNING', 4, 4);

        expect(mockNotifyUsers).toHaveBeenCalledWith([
          {
            userId: 'u1',
            type: 'SHOW_RETURNING',
            title: 'Futurama',
            body: 'La série reprend !',
            showId: 's1',
          },
        ]);
      },
    );

    it('sends empty notification list when status and seasons are unchanged or transition is from UPCOMING', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);

      await notifyChanges('s1', 'New Show', 'UPCOMING', 'RETURNING', 1, 1);

      expect(mockNotifyUsers).toHaveBeenCalledWith([]);
    });
  });

  describe('checkAndNotifySequels', () => {
    it('returns early when relations are undefined or have no active anime sequels', async () => {
      await checkAndNotifySequels('s1', 'Frieren', 100, undefined);

      const nonMatching: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'PREQUEL', node: { id: 10, type: 'ANIME', status: 'RELEASING', title: { english: 'Pre' } } },
          { relationType: 'SEQUEL', node: { id: 11, type: 'MANGA', status: 'RELEASING', title: { english: 'Manga' } } },
          { relationType: 'SEQUEL', node: { id: 12, type: 'ANIME', status: 'FINISHED', title: { english: 'Old S2' } } },
        ],
      };
      await checkAndNotifySequels('s1', 'Frieren', 100, nonMatching);

      expect(mockUserShowFindMany).not.toHaveBeenCalled();
    });

    it('returns early when there are no subscribers', async () => {
      mockUserShowFindMany.mockResolvedValue([]);
      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 200, type: 'ANIME', status: 'RELEASING', title: { english: 'S2' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Frieren', 100, relations);

      expect(mockShowFindMany).not.toHaveBeenCalled();
    });

    it('adds an already-imported sequel as PLAN_TO_WATCH without re-importing or notifying', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }, { userId: 'u2' }]);
      mockShowFindMany.mockResolvedValue([{ id: 's2', anilistId: 200 }]);

      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 200, type: 'ANIME', status: 'RELEASING', title: { english: 'Frieren S2' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Frieren', 100, relations);

      expect(mockImportShowFromAnilist).not.toHaveBeenCalled();
      expect(mockNotifyUsers).not.toHaveBeenCalled();
      expect(mockUserShowUpsert).toHaveBeenCalledTimes(2);
      expect(mockUserShowUpsert).toHaveBeenCalledWith({
        where: { userId_showId: { userId: 'u1', showId: 's2' } },
        update: {},
        create: { userId: 'u1', showId: 's2', status: 'PLAN_TO_WATCH' },
      });
    });

    it('imports a missing RELEASING sequel, notifies subscribers, and adds it as PLAN_TO_WATCH', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);
      mockShowFindMany.mockResolvedValue([]);
      mockImportShowFromAnilist.mockResolvedValue({ id: 's2-new' });
      mockNotificationFindFirst.mockResolvedValue(null);

      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 201, type: 'ANIME', status: 'RELEASING', title: { romaji: 'Frieren 2' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Frieren', 100, relations);

      expect(mockImportShowFromAnilist).toHaveBeenCalledWith(201, new Set([100]));
      expect(mockNotifyUsers).toHaveBeenCalledWith([
        {
          userId: 'u1',
          type: 'SHOW_RETURNING',
          title: 'Frieren',
          body: 'Suite en cours de diffusion : Frieren 2',
          showId: 's1',
        },
      ]);
      expect(mockUserShowUpsert).toHaveBeenCalledWith({
        where: { userId_showId: { userId: 'u1', showId: 's2-new' } },
        update: {},
        create: { userId: 'u1', showId: 's2-new', status: 'PLAN_TO_WATCH' },
      });
    });

    it('handles NOT_YET_RELEASED sequel with fallback title, null parentAnilistId, and sends only one notification across multiple sequels', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);
      mockShowFindMany.mockResolvedValue([]);
      mockImportShowFromAnilist
        .mockResolvedValueOnce({ id: 's2-new' })
        .mockResolvedValueOnce({ id: 's3-new' });
      mockNotificationFindFirst.mockResolvedValue(null);

      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 202, type: 'ANIME', status: 'NOT_YET_RELEASED', title: {} } },
          { relationType: 'SEQUEL', node: { id: 203, type: 'ANIME', status: 'RELEASING', title: { english: 'S3' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Frieren', null, relations);

      expect(mockImportShowFromAnilist).toHaveBeenNthCalledWith(1, 202, new Set());
      expect(mockNotifyUsers).toHaveBeenCalledTimes(1);
      expect(mockNotifyUsers).toHaveBeenCalledWith([
        {
          userId: 'u1',
          type: 'SHOW_RETURNING',
          title: 'Frieren',
          body: 'Suite annoncée : Suite',
          showId: 's1',
        },
      ]);
      expect(mockUserShowUpsert).toHaveBeenCalledTimes(2);
    });

    it('skips push notification when a SHOW_RETURNING notification was already sent within 30 days', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);
      mockShowFindMany.mockResolvedValue([]);
      mockImportShowFromAnilist.mockResolvedValue({ id: 's2-new' });
      mockNotificationFindFirst.mockResolvedValue({ id: 'notif-recent' });

      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 204, type: 'ANIME', status: 'RELEASING', title: { english: 'S2' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Frieren', 100, relations);

      expect(mockNotifyUsers).not.toHaveBeenCalled();
      expect(mockUserShowUpsert).toHaveBeenCalledTimes(1);
    });

    it('catches import errors and continues processing subsequent sequels', async () => {
      mockUserShowFindMany.mockResolvedValue([{ userId: 'u1' }]);
      mockShowFindMany.mockResolvedValue([]);
      mockImportShowFromAnilist
        .mockRejectedValueOnce(new Error('AniList down'))
        .mockResolvedValueOnce({ id: 's3-ok' });
      mockNotificationFindFirst.mockResolvedValue(null);

      const relations: AnilistPayload['relations'] = {
        edges: [
          { relationType: 'SEQUEL', node: { id: 301, type: 'ANIME', status: 'RELEASING', title: { english: 'Fail' } } },
          { relationType: 'SEQUEL', node: { id: 302, type: 'ANIME', status: 'RELEASING', title: { english: 'Ok' } } },
        ],
      };

      await checkAndNotifySequels('s1', 'Show', 100, relations);

      expect(mockUserShowUpsert).toHaveBeenCalledTimes(1);
      expect(mockUserShowUpsert).toHaveBeenCalledWith({
        where: { userId_showId: { userId: 'u1', showId: 's3-ok' } },
        update: {},
        create: { userId: 'u1', showId: 's3-ok', status: 'PLAN_TO_WATCH' },
      });
    });
  });
});
