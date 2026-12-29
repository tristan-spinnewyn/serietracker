import { describe, it, expect, vi, beforeEach } from 'vitest';

const {
  mockAuth,
  mockSharedListCreate,
  mockListMemberFindUnique,
  mockListMemberCreate,
  mockListItemAggregate,
  mockListItemUpsert,
  mockListItemDelete,
  mockListItemUpdateMany,
  mockShowRelationUpsert,
  mockUserFindUnique,
  mockTransaction,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockAuth: vi.fn(),
  mockSharedListCreate: vi.fn(),
  mockListMemberFindUnique: vi.fn(),
  mockListMemberCreate: vi.fn(),
  mockListItemAggregate: vi.fn(),
  mockListItemUpsert: vi.fn(),
  mockListItemDelete: vi.fn(),
  mockListItemUpdateMany: vi.fn(),
  mockShowRelationUpsert: vi.fn(),
  mockUserFindUnique: vi.fn(),
  mockTransaction: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock('@/lib/auth', () => ({ auth: mockAuth }));
vi.mock('@/lib/db', () => ({
  db: {
    sharedList: { create: mockSharedListCreate },
    listMember: { findUnique: mockListMemberFindUnique, create: mockListMemberCreate },
    listItem: {
      aggregate: mockListItemAggregate,
      upsert: mockListItemUpsert,
      delete: mockListItemDelete,
      updateMany: mockListItemUpdateMany,
    },
    showRelation: { upsert: mockShowRelationUpsert },
    user: { findUnique: mockUserFindUnique },
    $transaction: mockTransaction,
  },
}));
vi.mock('next/cache', () => ({ revalidatePath: mockRevalidatePath }));

import {
  createList,
  addShowToList,
  removeShowFromList,
  linkShows,
  addMemberToList,
  reorderList,
} from '@/lib/actions/lists';

describe('lists actions', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockAuth.mockResolvedValue({ user: { id: 'u1' } });
  });

  describe('createList', () => {
    it('crée une liste avec créateur comme membre', async () => {
      mockSharedListCreate.mockResolvedValue({ id: 'list-123' });

      const res = await createList({ name: 'Mes animes', emoji: '🌟', color: '#112233' });
      expect(res).toEqual({ id: 'list-123' });
      expect(mockSharedListCreate).toHaveBeenCalledWith({
        data: {
          name: 'Mes animes',
          emoji: '🌟',
          color: '#112233',
          createdById: 'u1',
          members: { create: { userId: 'u1' } },
        },
        select: { id: true },
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/lists');
    });

    it('refuse si non authentifié', async () => {
      mockAuth.mockResolvedValue(null);
      await expect(createList({ name: 'Test' })).rejects.toThrow('Non authentifié');
    });
  });

  describe('addShowToList', () => {
    it('rejette si l\'utilisateur n\'est pas membre de la liste', async () => {
      mockListMemberFindUnique.mockResolvedValue(null);
      await expect(addShowToList('list-1', 'show-1')).rejects.toThrow('Accès refusé');
    });

    it('ajoute le show avec position calculée', async () => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      mockTransaction.mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({ listItem: { aggregate: mockListItemAggregate, upsert: mockListItemUpsert } }),
      );
      mockListItemAggregate.mockResolvedValue({ _max: { position: 2 } });
      mockListItemUpsert.mockResolvedValue({});

      await addShowToList('list-1', 'show-1');
      expect(mockListItemUpsert).toHaveBeenCalledWith({
        where: { listId_showId: { listId: 'list-1', showId: 'show-1' } },
        update: {},
        create: { listId: 'list-1', showId: 'show-1', addedById: 'u1', position: 3 },
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/lists');
    });
  });

  describe('removeShowFromList', () => {
    it('supprime un show si l\'utilisateur est membre', async () => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      mockListItemDelete.mockResolvedValue({});

      await removeShowFromList('list-1', 'show-1');
      expect(mockListItemDelete).toHaveBeenCalledWith({
        where: { listId_showId: { listId: 'list-1', showId: 'show-1' } },
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/lists');
    });
  });

  describe('linkShows', () => {
    it('crée les relations bidirectionnelles avec transaction', async () => {
      mockTransaction.mockResolvedValue([{}, {}]);
      const res = await linkShows('showA', 'showB', 'SEQUEL');
      expect(res).toEqual({ success: true });
      expect(mockTransaction).toHaveBeenCalled();
    });

    it.each([
      ['an unknown relation type', 'showA', 'showB', 'HACKED'],
      ['a show linked to itself', 'showA', 'showA', 'SEQUEL'],
      ['a non-string id', { id: 'x' }, 'showB', 'SEQUEL'],
      ['an empty id', '', 'showB', 'SEQUEL'],
    ])('rejects %s', async (_label, fromId, toId, type) => {
      // @ts-expect-error -- server actions receive untrusted input at runtime
      await expect(linkShows(fromId, toId, type)).rejects.toThrow();
      expect(mockTransaction).not.toHaveBeenCalled();
    });
  });

  describe('addMemberToList', () => {
    it('refuse si l\'invitant n\'est pas membre', async () => {
      mockListMemberFindUnique.mockResolvedValue(null);
      const res = await addMemberToList('list-1', 'friend@test.com');
      expect(res).toEqual({ error: 'Accès refusé.' });
    });

    it('refuse si l\'utilisateur cible est introuvable', async () => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      mockUserFindUnique.mockResolvedValue(null);
      const res = await addMemberToList('list-1', 'ghost@test.com');
      expect(res).toEqual({ error: 'Aucun compte trouvé avec cet email.' });
    });

    it('refuse si l\'utilisateur s\'invite lui-même', async () => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      mockUserFindUnique.mockResolvedValue({ id: 'u1', name: 'Moi' });
      const res = await addMemberToList('list-1', 'me@test.com');
      expect(res).toEqual({ error: 'Tu es déjà membre de cette liste.' });
    });

    it('refuse si l\'utilisateur est déjà membre', async () => {
      mockListMemberFindUnique.mockResolvedValueOnce({ id: 'mem-1' }); // invitant
      mockUserFindUnique.mockResolvedValue({ id: 'u2', name: 'Ami' });
      mockListMemberFindUnique.mockResolvedValueOnce({ id: 'mem-2' }); // déjà membre
      const res = await addMemberToList('list-1', 'friend@test.com');
      expect(res).toEqual({ error: 'Ami est déjà membre.' });
    });

    it('ajoute le membre avec succès', async () => {
      mockListMemberFindUnique.mockResolvedValueOnce({ id: 'mem-1' });
      mockUserFindUnique.mockResolvedValue({ id: 'u2', name: 'Ami' });
      mockListMemberFindUnique.mockResolvedValueOnce(null);
      mockListMemberCreate.mockResolvedValue({});

      const res = await addMemberToList('list-1', 'friend@test.com');
      expect(res).toEqual({ success: true, name: 'Ami' });
      expect(mockListMemberCreate).toHaveBeenCalledWith({
        data: { listId: 'list-1', userId: 'u2' },
      });
      expect(mockRevalidatePath).toHaveBeenCalledWith('/lists');
    });
  });

  describe('reorderList', () => {
    it('met à jour les positions dans une transaction', async () => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      mockListItemUpdateMany.mockResolvedValue({ count: 1 });
      mockTransaction.mockResolvedValue([{ count: 1 }, { count: 1 }]);

      await reorderList('list-1', ['show-2', 'show-1']);
      expect(mockTransaction).toHaveBeenCalled();
      expect(mockListItemUpdateMany).toHaveBeenCalledTimes(2);
      expect(mockRevalidatePath).toHaveBeenCalledWith('/lists');
    });

    it.each([
      ['a non-array payload', 'show-1'],
      ['non-string ids', [1, 2]],
      ['an oversized array', Array.from({ length: 1001 }, (_, i) => `show-${i}`)],
    ])('rejects %s', async (_label, ids) => {
      mockListMemberFindUnique.mockResolvedValue({ id: 'mem-1' });
      // @ts-expect-error -- server actions receive untrusted input at runtime
      await expect(reorderList('list-1', ids)).rejects.toThrow();
      expect(mockTransaction).not.toHaveBeenCalled();
    });

    it('rejects invalid listId/showId/email across list actions', async () => {
      await expect(addShowToList('', 'show-1')).rejects.toThrow();
      await expect(addShowToList('list-1', '')).rejects.toThrow();
      await expect(removeShowFromList('', 'show-1')).rejects.toThrow();
      await expect(reorderList('', ['show-1'])).rejects.toThrow();

      // @ts-expect-error -- runtime untrusted input
      const badEmail = await addMemberToList('list-1', { bad: true });
      expect(badEmail).toEqual({ error: 'Email invalide.' });
      expect(mockListMemberFindUnique).not.toHaveBeenCalled();
    });
  });
});
