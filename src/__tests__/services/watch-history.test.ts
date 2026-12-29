import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  userEpisode: {
    createMany: vi.fn(),
  },
  episode: {
    findMany: vi.fn(),
    count: vi.fn(),
  },
  $transaction: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db }));
vi.mock('@/lib/services/watch-progress', () => ({
  notifyCompletedSeasons: vi.fn().mockResolvedValue(undefined),
  completeFinishedShows: vi.fn().mockResolvedValue(['show-1']),
}));

import { markEpisodesWatched } from '@/lib/services/watch-history';
import { notifyCompletedSeasons, completeFinishedShows } from '@/lib/services/watch-progress';

describe('watch-history service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('batch-inserts deduplicated episodes with createMany(skipDuplicates: true) without $transaction', async () => {
    db.userEpisode.createMany.mockResolvedValue({ count: 2 });

    const completed = await markEpisodesWatched('u1', ['ep-1', 'ep-2', 'ep-1']);

    expect(db.$transaction).not.toHaveBeenCalled();
    expect(db.userEpisode.createMany).toHaveBeenCalledWith({
      data: [
        { userId: 'u1', episodeId: 'ep-1' },
        { userId: 'u1', episodeId: 'ep-2' },
      ],
      skipDuplicates: true,
    });
    expect(notifyCompletedSeasons).toHaveBeenCalledWith('u1', ['ep-1', 'ep-2']);
    expect(completeFinishedShows).toHaveBeenCalledWith('u1', ['ep-1', 'ep-2']);
    expect(completed).toEqual(['show-1']);
  });

  it('returns empty array without hitting the database when episodeIds is empty', async () => {
    const completed = await markEpisodesWatched('u1', []);

    expect(completed).toEqual([]);
    expect(db.userEpisode.createMany).not.toHaveBeenCalled();
    expect(notifyCompletedSeasons).not.toHaveBeenCalled();
  });
});
