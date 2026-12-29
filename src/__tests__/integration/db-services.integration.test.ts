import { describe, it, expect, afterEach, afterAll } from 'vitest';
import { compare } from 'bcryptjs';
import { randomUUID } from 'crypto';
import { db } from '@/lib/db';
import { createAccount, changePassword } from '@/lib/services/accounts';
import {
  getUserLists,
  isListMember,
  appendShowToList,
  reorderListItems,
  deleteListItem,
  inviteToList,
} from '@/lib/services/shared-lists';
import { markEpisodeWatched, unmarkShowWatched } from '@/lib/services/watch-history';

const createdListIds: string[] = [];
const createdShowIds: string[] = [];
const createdUserEmails: string[] = [];

function uniqueEmail(prefix: string): string {
  const email = `${prefix}-${randomUUID()}@integration.test`;
  createdUserEmails.push(email);
  return email;
}

async function createTestUser(prefix: string, name: string, password = 'Password123!') {
  const email = uniqueEmail(prefix);
  const res = await createAccount({ name, email, password });
  expect(res).toEqual({ success: true });
  return db.user.findUniqueOrThrow({ where: { email } });
}

async function createTestShow(
  title: string,
  status: 'ENDED' | 'RETURNING' = 'ENDED',
  episodeCount = 2,
) {
  const show = await db.show.create({
    data: {
      title,
      type: 'SERIES',
      status,
      totalSeasons: 1,
      seasons: {
        create: {
          number: 1,
          title: 'Saison 1',
          episodes: {
            create: Array.from({ length: episodeCount }, (_, i) => ({
              number: i + 1,
              title: `Episode ${i + 1}`,
              airDate: new Date('2024-01-01T00:00:00Z'),
            })),
          },
        },
      },
    },
    include: {
      seasons: {
        include: { episodes: { orderBy: { number: 'asc' } } },
      },
    },
  });
  createdShowIds.push(show.id);
  return show;
}

describe('PostgreSQL integration: core DB services', () => {
  afterEach(async () => {
    if (createdListIds.length) {
      await db.sharedList.deleteMany({ where: { id: { in: createdListIds } } });
      createdListIds.length = 0;
    }
    if (createdShowIds.length) {
      await db.show.deleteMany({ where: { id: { in: createdShowIds } } });
      createdShowIds.length = 0;
    }
    if (createdUserEmails.length) {
      await db.user.deleteMany({ where: { email: { in: createdUserEmails } } });
      createdUserEmails.length = 0;
    }
  });

  afterAll(async () => {
    await db.$disconnect();
  });

  describe('accounts service', () => {
    it('persists email and bcrypt hash, rejects duplicate email, and increments sessionVersion on password change', async () => {
      const email = uniqueEmail('acct');
      const created = await createAccount({ name: 'Jean Paul', email, password: 'InitialPassword1!' });
      expect(created).toEqual({ success: true });

      const user = await db.user.findUniqueOrThrow({ where: { email } });
      expect(user.initials).toBe('JP');
      expect(user.sessionVersion).toBe(0);
      expect(user.passwordHash).not.toBe('InitialPassword1!');
      expect(await compare('InitialPassword1!', user.passwordHash)).toBe(true);

      const duplicate = await createAccount({ name: 'Other', email, password: 'AnotherPassword1!' });
      expect(duplicate).toEqual({ error: 'Un compte existe déjà avec cet email.' });

      const wrongCurrent = await changePassword(user.id, 'WrongPass1!', 'NewPassword2!');
      expect(wrongCurrent).toEqual({ error: 'Mot de passe actuel incorrect.' });

      const unchanged = await db.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(unchanged.sessionVersion).toBe(0);

      const changed = await changePassword(user.id, 'InitialPassword1!', 'NewPassword2!');
      expect(changed).toEqual({ success: true });

      const updated = await db.user.findUniqueOrThrow({ where: { id: user.id } });
      expect(updated.sessionVersion).toBe(1);
      expect(await compare('NewPassword2!', updated.passwordHash)).toBe(true);
      expect(await compare('InitialPassword1!', updated.passwordHash)).toBe(false);
    });
  });

  describe('shared-lists service', () => {
    it('manages memberships, item ordering, idempotent appends, invitations, and deletions', async () => {
      const owner = await createTestUser('list-owner', 'Alice');
      const guest = await createTestUser('list-guest', 'Bob');
      const showA = await createTestShow('Show Alpha', 'RETURNING', 1);
      const showB = await createTestShow('Show Beta', 'RETURNING', 1);

      const list = await db.sharedList.create({
        data: {
          name: 'Weekend Watchlist',
          createdById: owner.id,
          members: { create: { userId: owner.id } },
        },
      });
      createdListIds.push(list.id);

      expect(await isListMember(list.id, owner.id)).toBe(true);
      expect(await isListMember(list.id, guest.id)).toBe(false);

      // Non-member cannot invite
      expect(await inviteToList(list.id, guest.id, owner.email)).toEqual({ error: 'Accès refusé.' });

      // Owner invites guest (with mixed case + whitespace email)
      expect(await inviteToList(list.id, owner.id, `  ${guest.email.toUpperCase()}  `)).toEqual({
        success: true,
        name: 'Bob',
      });
      expect(await isListMember(list.id, guest.id)).toBe(true);

      // Duplicate invite rejected
      expect(await inviteToList(list.id, owner.id, guest.email)).toEqual({
        error: 'Bob est déjà membre.',
      });

      // Append two shows (duplicate append is a no-op via unique constraint upsert)
      await appendShowToList(list.id, showA.id, owner.id);
      await appendShowToList(list.id, showA.id, owner.id);
      await appendShowToList(list.id, showB.id, guest.id);

      let { lists } = await getUserLists(guest.id);
      expect(lists).toHaveLength(1);
      expect(lists[0].items.map(i => i.show.id)).toEqual([showA.id, showB.id]);

      // Reorder items in a real DB transaction
      await reorderListItems(list.id, [showB.id, showA.id]);
      ({ lists } = await getUserLists(owner.id));
      expect(lists[0].items.map(i => i.show.id)).toEqual([showB.id, showA.id]);

      // Delete one item and verify idempotent second delete
      await deleteListItem(list.id, showB.id);
      await deleteListItem(list.id, showB.id);
      ({ lists } = await getUserLists(owner.id));
      expect(lists[0].items.map(i => i.show.id)).toEqual([showA.id]);

      // Deleting the list cascades to members and items
      await db.sharedList.delete({ where: { id: list.id } });
      createdListIds.pop();
      expect(await db.listMember.count({ where: { listId: list.id } })).toBe(0);
      expect(await db.listItem.count({ where: { listId: list.id } })).toBe(0);
    });
  });

  describe('watch-history & watch-progress services', () => {
    it('auto-adds show as WATCHING, creates SEASON_COMPLETE notification, auto-completes ENDED show, and resets on unmarkShowWatched', async () => {
      const user = await createTestUser('watcher', 'Charlie');
      const show = await createTestShow('Mini Series', 'ENDED', 2);
      const [ep1, ep2] = show.seasons[0].episodes;

      // Watching episode 1 auto-creates UserShow as WATCHING; season not complete yet
      const completedAfterEp1 = await markEpisodeWatched(user.id, ep1.id);
      expect(completedAfterEp1).toEqual([]);

      let userShow = await db.userShow.findUniqueOrThrow({
        where: { userId_showId: { userId: user.id, showId: show.id } },
      });
      expect(userShow.status).toBe('WATCHING');
      expect(await db.notification.count({ where: { userId: user.id, showId: show.id } })).toBe(0);

      // Watching episode 2 finishes season 1 & completes the ENDED show
      const completedAfterEp2 = await markEpisodeWatched(user.id, ep2.id);
      expect(completedAfterEp2).toEqual([show.id]);

      userShow = await db.userShow.findUniqueOrThrow({
        where: { userId_showId: { userId: user.id, showId: show.id } },
      });
      expect(userShow.status).toBe('COMPLETED');

      const notifs = await db.notification.findMany({
        where: { userId: user.id, showId: show.id, type: 'SEASON_COMPLETE' },
      });
      expect(notifs).toHaveLength(1);
      expect(notifs[0].title).toBe('Mini Series');
      expect(notifs[0].body).toContain('saison 1');

      // Unmarking the show clears all watched episodes and resets status to PLAN_TO_WATCH
      await unmarkShowWatched(user.id, show.id);

      const remainingWatched = await db.userEpisode.count({
        where: { userId: user.id, episodeId: { in: [ep1.id, ep2.id] } },
      });
      expect(remainingWatched).toBe(0);

      userShow = await db.userShow.findUniqueOrThrow({
        where: { userId_showId: { userId: user.id, showId: show.id } },
      });
      expect(userShow.status).toBe('PLAN_TO_WATCH');
    });
  });
});
