'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';
import { requireSession } from '@/lib/session';
import { idSchema, idListSchema } from '@/lib/validation';
import { consumeRateLimit, RATE_LIMITS } from '@/lib/rate-limit';
import {
  upsertUserShow as saveUserShow,
  removeUserShow as deleteUserShow,
  toggleShowNotif as saveShowNotif,
  rateShow as saveShowRating,
} from '@/lib/services/user-shows';
import {
  markEpisodeWatched, unmarkEpisodeWatched, markEpisodesWatched, markCompletedShowsWatched,
  markShowWatched, unmarkShowWatched,
} from '@/lib/services/watch-history';
import type { WatchStatus } from '@prisma/client';

function revalidateWatchStatusPages() {
  revalidatePath('/dashboard');
  revalidatePath('/library');
  revalidatePath('/binge');
  revalidatePath('/termine');
}

// Pages showing shows that just moved to COMPLETED
function revalidateCompleted(showIds: string[]) {
  if (!showIds.length) return;
  revalidateWatchStatusPages();
  for (const showId of showIds) {
    revalidatePath(`/show/${showId}`);
  }
}

// ── Ajouter / modifier le statut d'un show ──────────────────────────────────

const upsertSchema = z.object({
  showId: idSchema,
  status: z.enum(['WATCHING', 'COMPLETED', 'PLAN_TO_WATCH', 'DROPPED', 'PAUSED']),
});

const ratingSchema = z.number().finite().min(0).max(5).nullable();

export async function upsertUserShow(data: { showId: string; status: WatchStatus }) {
  const session = await requireSession();
  const { showId, status } = upsertSchema.parse(data);

  await saveUserShow(session.user.id, showId, status);

  revalidateWatchStatusPages();
  revalidatePath(`/show/${showId}`);
}

// ── Supprimer un show de sa liste ────────────────────────────────────────────

export async function removeUserShow(rawShowId: string) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);

  await deleteUserShow(session.user.id, showId);

  revalidateWatchStatusPages();
  revalidatePath(`/show/${showId}`);
}

// ── Marquer / démarquer un épisode ───────────────────────────────────────────

export async function toggleEpisode(rawEpisodeId: string, rawWatched: boolean) {
  const session = await requireSession();
  const episodeId = idSchema.parse(rawEpisodeId);
  const watched = z.boolean().parse(rawWatched);

  if (watched) {
    revalidateCompleted(await markEpisodeWatched(session.user.id, episodeId));
  } else {
    await unmarkEpisodeWatched(session.user.id, episodeId);
  }

  revalidatePath('/show/[id]', 'page');
}

// ── Réimporter manuellement un show ─────────────────────────────────────────

export async function resyncShow(rawShowId: string) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);
  if (!consumeRateLimit(`resync:${session.user.id}`, RATE_LIMITS.resyncPerUser).allowed) {
    throw new Error('Trop de synchronisations, réessaie dans une minute.');
  }
  const { syncShow } = await import('@/lib/sync/sync-show');
  await syncShow(showId);
  revalidatePath(`/show/${showId}`);
}

// ── Marquer plusieurs épisodes comme vus ─────────────────────────────────────

// Long-running anime can exceed a thousand episodes
const MAX_BATCH_EPISODES = 5000;

export async function markEpisodesWatchedBatch(rawEpisodeIds: string[]) {
  const session = await requireSession();
  const episodeIds = idListSchema(MAX_BATCH_EPISODES).parse(rawEpisodeIds);
  if (!episodeIds.length) return;

  revalidateCompleted(await markEpisodesWatched(session.user.id, episodeIds));
  revalidatePath('/show/[id]', 'page');
}

// ── Marquer tous les épisodes des shows terminés comme vus ──────────────────

export async function markAllCompletedEpisodesWatched(): Promise<{ count: number }> {
  const session = await requireSession();
  const count = await markCompletedShowsWatched(session.user.id);
  if (!count) return { count };

  revalidateWatchStatusPages();
  return { count };
}

// ── Tout marquer comme vu et passer en Terminé ──────────────────────────────

export async function markShowAllWatched(rawShowId: string) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);
  if (!(await markShowWatched(session.user.id, showId))) return;

  revalidatePath(`/show/${showId}`);
  revalidateWatchStatusPages();
}

// ── Tout marquer comme non vu ───────────────────────────────────────────────

export async function unmarkShowAllWatched(rawShowId: string) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);
  await unmarkShowWatched(session.user.id, showId);

  revalidatePath(`/show/${showId}`);
  revalidateWatchStatusPages();
}

// ── Toggle notification pour un show ────────────────────────────────────────

export async function toggleShowNotif(rawShowId: string, rawEnabled: boolean) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);
  const enabled = z.boolean().parse(rawEnabled);

  await saveShowNotif(session.user.id, showId, enabled);

  revalidatePath(`/show/${showId}`);
}

// ── Noter un show ────────────────────────────────────────────────────────────

export async function rateShow(rawShowId: string, rawRating: number | null) {
  const session = await requireSession();
  const showId = idSchema.parse(rawShowId);
  const parsedRating = ratingSchema.parse(rawRating);

  await saveShowRating(session.user.id, showId, parsedRating);

  revalidatePath(`/show/${showId}`);
}
