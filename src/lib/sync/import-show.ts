import { db } from '@/lib/db';
import { isUniqueConstraintError } from '@/lib/prisma-errors';
import { fetchTmdbDetail } from '@/lib/tmdb/client';
import { fetchAnilistDetail } from '@/lib/anilist/client';
import { nextSyncMs } from '@/lib/sync/sync-schedule';
import { linkShowsBothWays } from '@/lib/services/show-relations';
import type { Show } from '@prisma/client';
import type { TmdbSeason } from '@/lib/tmdb/client';
import { ANILIST_RELATION_MAP } from '@/lib/shows/relations';

// ── TMDB ──────────────────────────────────────────────────────────────────────

export async function importShowFromTmdb(tmdbId: number): Promise<Show> {
  const existing = await db.show.findUnique({ where: { tmdbId } });
  if (existing) return existing;

  const detail = await fetchTmdbDetail(tmdbId);
  if (!detail) throw new Error(`TMDB ${tmdbId} introuvable`);

  let show: Show;
  try {
    show = await db.show.create({
      data: {
        tmdbId,
        title: detail.title,
        originalTitle: detail.originalTitle,
        type: 'SERIES',
        status: detail.status,
        genre: detail.genre,
        network: detail.network,
        overview: detail.overview,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        year: detail.year,
        runtime: detail.runtime,
        totalSeasons: detail.totalSeasons,
        providers: detail.providers,
        providerLinks: detail.providerLinks,
        syncPriority: 0,
        lastSyncedAt: new Date(),
        nextSyncAt: new Date(Date.now() + nextSyncMs(detail.status)),
      },
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const concurrent = await db.show.findUnique({ where: { tmdbId } });
      if (concurrent) return concurrent;
    }
    throw err;
  }

  await syncSeasons(show.id, detail.seasons);
  return show;
}

// ── AniList ───────────────────────────────────────────────────────────────────

export async function importShowFromAnilist(
  anilistId: number,
  _visited?: Set<number>,
  skipRelations = false,
): Promise<Show> {
  const existing = await db.show.findUnique({ where: { anilistId } });
  if (existing) return existing;

  const detail = await fetchAnilistDetail(anilistId);
  if (!detail) throw new Error(`AniList ${anilistId} introuvable`);

  let show: Show;
  try {
    show = await db.show.create({
      data: {
        anilistId,
        title: detail.title,
        originalTitle: detail.originalTitle,
        type: 'ANIME',
        status: detail.status,
        genre: detail.genre,
        network: detail.network,
        overview: detail.overview,
        posterPath: detail.posterPath,
        backdropPath: detail.backdropPath,
        year: detail.year,
        runtime: detail.runtime,
        totalSeasons: detail.totalSeasons,
        providers: detail.providers,
        providerLinks: detail.providerLinks,
        syncPriority: 0,
        lastSyncedAt: new Date(),
        nextSyncAt: new Date(Date.now() + nextSyncMs(detail.status)),
      },
    });
  } catch (err) {
    if (isUniqueConstraintError(err)) {
      const concurrent = await db.show.findUnique({ where: { anilistId } });
      if (concurrent) return concurrent;
    }
    throw err;
  }

  if (detail.episodes.length > 0) {
    const season = await db.season.create({
      data: { showId: show.id, number: 1, title: 'Saison 1', year: detail.year },
    });
    await db.episode.createMany({
      data: detail.episodes.map(ep => ({
        seasonId: season.id,
        number: ep.number,
        airDate: ep.airDate,
      })),
      skipDuplicates: true,
    });
  }

  if (!skipRelations && detail.relations.length > 0) {
    await linkExistingAnilistRelations(show.id, detail.relations);
  }

  return show;
}

/** Links a show to related AniList shows that are already stored in the database. */
async function linkExistingAnilistRelations(
  showId: string,
  relations: Array<{ anilistId: number; relationType: string }>,
): Promise<void> {
  const relIds = [...new Set(relations.map(r => r.anilistId))];
  if (!relIds.length) return;

  const existingShows = await db.show.findMany({
    where: { anilistId: { in: relIds } },
    select: { id: true, anilistId: true },
  });
  const byAnilistId = new Map(existingShows.map(s => [s.anilistId, s.id]));

  for (const rel of relations) {
    const targetId = byAnilistId.get(rel.anilistId);
    if (!targetId || targetId === showId) continue;
    const relType = ANILIST_RELATION_MAP[rel.relationType] ?? 'RELATED';
    await linkShowsBothWays(showId, targetId, relType);
  }
}

async function syncSeasons(showId: string, seasons: TmdbSeason[]) {
  for (const s of seasons) {
    const season = await db.season.upsert({
      where: { showId_number: { showId, number: s.number } },
      update: { title: s.title, year: s.year },
      create: { showId, number: s.number, title: s.title, year: s.year, posterPath: s.posterPath },
    });
    for (const ep of s.episodes) {
      await db.episode.upsert({
        where: { seasonId_number: { seasonId: season.id, number: ep.number } },
        update: { title: ep.title, overview: ep.overview, runtime: ep.runtime, airDate: ep.airDate },
        create: {
          seasonId: season.id,
          number: ep.number,
          title: ep.title,
          overview: ep.overview,
          runtime: ep.runtime,
          airDate: ep.airDate,
          stillPath: ep.stillPath,
        },
      });
    }
  }
}
