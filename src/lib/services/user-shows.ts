import type { WatchStatus } from '@prisma/client';
import { db } from '@/lib/db';

/** Adds a show to the user's list or updates its watch status. */
export async function upsertUserShow(userId: string, showId: string, status: WatchStatus): Promise<void> {
  await db.userShow.upsert({
    where: { userId_showId: { userId, showId } },
    update: { status },
    create: { userId, showId, status },
  });
}

/** Removes a show from the user's list (no-op if already absent). */
export async function removeUserShow(userId: string, showId: string): Promise<void> {
  await db.userShow.delete({
    where: { userId_showId: { userId, showId } },
  }).catch(() => null);
}

/** Updates notification preference for a followed show without throwing if absent. */
export async function toggleShowNotif(userId: string, showId: string, enabled: boolean): Promise<void> {
  await db.userShow.updateMany({
    where: { userId, showId },
    data: { notifyEnabled: enabled },
  });
}

/** Saves a half-star rounded rating (0.5..5), or clears it to null when <= 0 or null. */
export async function rateShow(userId: string, showId: string, rawRating: number | null): Promise<void> {
  const rating = rawRating === null || rawRating <= 0
    ? null
    : Math.round(rawRating * 2) / 2;

  await db.userShow.updateMany({
    where: { userId, showId },
    data: { rating },
  });
}
