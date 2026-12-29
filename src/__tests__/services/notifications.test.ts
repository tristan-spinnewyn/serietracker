import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => ({
  notification: {
    findMany: vi.fn(),
    updateMany: vi.fn(),
  },
}));

vi.mock('@/lib/db', () => ({ db }));

import {
  getRecentNotifications,
  markAllNotificationsReadForUser,
} from '@/lib/services/notifications';

describe('notifications service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('fetches up to 50 recent notifications newest first', async () => {
    db.notification.findMany.mockResolvedValue([]);

    await getRecentNotifications('u1');

    expect(db.notification.findMany).toHaveBeenCalledWith({
      where: { userId: 'u1' },
      orderBy: { createdAt: 'desc' },
      take: 50,
    });
  });

  it('marks all unread notifications as read for the user', async () => {
    db.notification.updateMany.mockResolvedValue({ count: 3 });

    await markAllNotificationsReadForUser('u1');

    expect(db.notification.updateMany).toHaveBeenCalledWith({
      where: { userId: 'u1', read: false },
      data: { read: true },
    });
  });
});
