import { describe, it, expect, vi, beforeEach } from 'vitest';

const db = vi.hoisted(() => {
  const listItem = {
    aggregate: vi.fn(),
    upsert: vi.fn(),
    delete: vi.fn(),
    updateMany: vi.fn(),
  };
  const sharedList = {
    create: vi.fn(),
    findMany: vi.fn(),
  };
  const listMember = {
    findUnique: vi.fn(),
    create: vi.fn(),
  };
  const user = {
    findUnique: vi.fn(),
  };
  return {
    sharedList,
    listMember,
    listItem,
    user,
    $transaction: vi.fn(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return arg({ sharedList, listMember, listItem, user });
      }
      return Promise.all(arg as Promise<unknown>[]);
    }),
  };
});

vi.mock('@/lib/db', () => ({ db }));

import {
  createSharedList,
  appendShowToList,
  reorderListItems,
} from '@/lib/services/shared-lists';

describe('shared-lists service', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    db.$transaction.mockImplementation(async (arg: unknown) => {
      if (typeof arg === 'function') {
        return arg({
          sharedList: db.sharedList,
          listMember: db.listMember,
          listItem: db.listItem,
          user: db.user,
        });
      }
      return Promise.all(arg as Promise<unknown>[]);
    });
  });

  describe('createSharedList', () => {
    it('creates a list with the creator as initial member and returns its id', async () => {
      db.sharedList.create.mockResolvedValue({ id: 'list-1' });

      const result = await createSharedList('u1', {
        name: 'Weekend',
        emoji: '🍿',
        color: '#A855F7',
      });

      expect(result).toEqual({ id: 'list-1' });
      expect(db.sharedList.create).toHaveBeenCalledWith({
        data: {
          name: 'Weekend',
          emoji: '🍿',
          color: '#A855F7',
          createdById: 'u1',
          members: { create: { userId: 'u1' } },
        },
        select: { id: true },
      });
    });
  });

  describe('appendShowToList', () => {
    it('inserts at position 0 when the list is empty inside a transaction', async () => {
      db.listItem.aggregate.mockResolvedValue({ _max: { position: null } });
      db.listItem.upsert.mockResolvedValue({});

      await appendShowToList('list-1', 'show-1', 'u1');

      expect(db.$transaction).toHaveBeenCalledTimes(1);
      expect(db.listItem.aggregate).toHaveBeenCalledWith({
        where: { listId: 'list-1' },
        _max: { position: true },
      });
      expect(db.listItem.upsert).toHaveBeenCalledWith({
        where: { listId_showId: { listId: 'list-1', showId: 'show-1' } },
        update: {},
        create: { listId: 'list-1', showId: 'show-1', addedById: 'u1', position: 0 },
      });
    });

    it('computes max(position) + 1 to avoid collisions after deletions', async () => {
      db.listItem.aggregate.mockResolvedValue({ _max: { position: 4 } });
      db.listItem.upsert.mockResolvedValue({});

      await appendShowToList('list-1', 'show-2', 'u1');

      expect(db.listItem.upsert).toHaveBeenCalledWith({
        where: { listId_showId: { listId: 'list-1', showId: 'show-2' } },
        update: {},
        create: { listId: 'list-1', showId: 'show-2', addedById: 'u1', position: 5 },
      });
    });
  });

  describe('reorderListItems', () => {
    it('deduplicates show ids and uses updateMany per (listId, showId) inside a transaction', async () => {
      db.listItem.updateMany.mockResolvedValue({ count: 1 });

      await reorderListItems('list-1', ['show-2', 'show-1', 'show-2']);

      expect(db.$transaction).toHaveBeenCalledTimes(1);
      expect(db.listItem.updateMany).toHaveBeenCalledTimes(2);
      expect(db.listItem.updateMany).toHaveBeenNthCalledWith(1, {
        where: { listId: 'list-1', showId: 'show-2' },
        data: { position: 0 },
      });
      expect(db.listItem.updateMany).toHaveBeenNthCalledWith(2, {
        where: { listId: 'list-1', showId: 'show-1' },
        data: { position: 1 },
      });
    });

    it('skips the transaction when the list of ids is empty', async () => {
      await reorderListItems('list-1', []);
      expect(db.$transaction).not.toHaveBeenCalled();
      expect(db.listItem.updateMany).not.toHaveBeenCalled();
    });
  });
});
