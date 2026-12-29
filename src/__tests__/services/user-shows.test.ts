import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  userShow: {
    upsert: vi.fn(),
    delete: vi.fn(),
    updateMany: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db }));

import {
  upsertUserShow,
  removeUserShow,
  toggleShowNotif,
  rateShow,
} from '@/lib/services/user-shows';

describe('user-shows service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('upserts user show watch status', async () => {
    db.userShow.upsert.mockResolvedValue({});

    await upsertUserShow('u1', 's1', 'WATCHING');

    expect(db.userShow.upsert).toHaveBeenCalledWith({
      where: { userId_showId: { userId: 'u1', showId: 's1' } },
      update: { status: 'WATCHING' },
      create: { userId: 'u1', showId: 's1', status: 'WATCHING' },
    });
  });

  it('removes user show and ignores missing records', async () => {
    db.userShow.delete.mockRejectedValue(new Error('P2025'));

    await expect(removeUserShow('u1', 's1')).resolves.toBeUndefined();
    expect(db.userShow.delete).toHaveBeenCalledWith({
      where: { userId_showId: { userId: 'u1', showId: 's1' } },
    });
  });

  it('updates notification preference with updateMany', async () => {
    db.userShow.updateMany.mockResolvedValue({ count: 1 });

    await toggleShowNotif('u1', 's1', false);

    expect(db.userShow.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', showId: 's1' },
      data: { notifyEnabled: false },
    });
  });

  it('rounds rating to nearest 0.5 and stores null when cleared', async () => {
    db.userShow.updateMany.mockResolvedValue({ count: 1 });

    await rateShow('u1', 's1', 3.7);
    expect(db.userShow.updateMany).toHaveBeenLastCalledWith({
      where: { userId: 'u1', showId: 's1' },
      data: { rating: 3.5 },
    });

    await rateShow('u1', 's1', 0);
    expect(db.userShow.updateMany).toHaveBeenLastCalledWith({
      where: { userId: 'u1', showId: 's1' },
      data: { rating: null },
    });

    await rateShow('u1', 's1', null);
    expect(db.userShow.updateMany).toHaveBeenLastCalledWith({
      where: { userId: 'u1', showId: 's1' },
      data: { rating: null },
    });
  });
});
