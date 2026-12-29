import { db } from '@/lib/db';
import { notifyUsers, type NotificationPayload } from '@/lib/notifications/notify';

function dedupKey(n: { userId: string; showId: string | null; type: string; body: string }): string {
  return `${n.userId}:${n.showId ?? ''}:${n.type}:${n.body}`;
}

/**
 * Daily job: notifies followers of episodes airing today (NEW_EPISODE) and
 * tomorrow (EPISODE_TOMORROW), deduplicated per episode per day and dispatched
 * in batch via notifyUsers. Returns how many notifications were sent.
 */
export async function sendEpisodeNotifications(): Promise<number> {
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const tomorrow = new Date(today);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const dayAfter = new Date(tomorrow);
  dayAfter.setDate(dayAfter.getDate() + 1);

  const episodeInclude = {
    season: {
      include: {
        show: {
          include: { userShows: { where: { notifyEnabled: true } } },
        },
      },
    },
  };

  const [todayEps, tomorrowEps, alreadySent] = await Promise.all([
    db.episode.findMany({
      where: {
        airDate: { gte: today, lt: tomorrow },
        season: { show: { userShows: { some: { notifyEnabled: true } } } },
      },
      include: episodeInclude,
    }),
    db.episode.findMany({
      where: {
        airDate: { gte: tomorrow, lt: dayAfter },
        season: { show: { userShows: { some: { notifyEnabled: true } } } },
      },
      include: episodeInclude,
    }),
    db.notification.findMany({
      where: {
        type: { in: ['NEW_EPISODE', 'EPISODE_TOMORROW'] },
        createdAt: { gte: today },
      },
      select: { userId: true, showId: true, type: true, body: true },
    }),
  ]);

  const seen = new Set(alreadySent.map(dedupKey));
  const pending: NotificationPayload[] = [];

  const enqueue = (payload: NotificationPayload) => {
    const key = dedupKey(payload);
    if (seen.has(key)) return;
    seen.add(key);
    pending.push(payload);
  };

  for (const ep of todayEps) {
    const show = ep.season.show;
    for (const us of show.userShows) {
      enqueue({
        userId: us.userId,
        type: 'NEW_EPISODE',
        title: show.title,
        body: `S${ep.season.number} · E${ep.number} — ${ep.title ?? 'Nouvel épisode'} sort aujourd'hui`,
        showId: show.id,
      });
    }
  }

  for (const ep of tomorrowEps) {
    const show = ep.season.show;
    for (const us of show.userShows) {
      enqueue({
        userId: us.userId,
        type: 'EPISODE_TOMORROW',
        title: show.title,
        body: `S${ep.season.number} · E${ep.number} sort demain`,
        showId: show.id,
      });
    }
  }

  await notifyUsers(pending);
  return pending.length;
}
