import { db } from '@/lib/db';

const RECENT_LIMIT = 50;

/** The user's most recent notifications, newest first. */
export function getRecentNotifications(userId: string) {
  return db.notification.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take: RECENT_LIMIT,
  });
}

/** Marks every unread notification for the given user as read. */
export async function markAllNotificationsReadForUser(userId: string): Promise<void> {
  await db.notification.updateMany({
    where: { userId, read: false },
    data: { read: true },
  });
}
