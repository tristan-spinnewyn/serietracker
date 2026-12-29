import { describe, it, expect, vi, beforeEach } from 'vitest';

const { db, mockHash } = vi.hoisted(() => ({
  db: {
    user: {
      findUnique: vi.fn(),
      create: vi.fn(),
      update: vi.fn(),
    },
  },
  mockHash: vi.fn(),
}));

vi.mock('@/lib/db', () => ({ db }));
vi.mock('bcryptjs', () => ({
  hash: mockHash,
  compare: vi.fn(),
}));

import { initialsFor, createAccount, updateUserPlatforms } from '@/lib/services/accounts';

describe('initialsFor', () => {
  it.each([
    ['Jean Paul', 'JP'],
    ['  jean   paul  ', 'JP'],
    ['Léa', 'L'],
    ['Anne Marie Claire', 'AM'],
  ])('turns %j into %j', (name, initials) => {
    expect(initialsFor(name)).toBe(initials);
  });
});

describe('createAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHash.mockResolvedValue('hashed-pw');
  });

  it('returns duplicate email error on concurrent Prisma P2002 race condition', async () => {
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockRejectedValue(Object.assign(new Error('Unique constraint failed'), { code: 'P2002' }));

    const result = await createAccount({
      name: 'Alice',
      email: 'alice@example.com',
      password: 'securePassword1',
    });

    expect(result).toEqual({ error: 'Un compte existe déjà avec cet email.' });
  });

  it('rethrows unexpected database errors during account creation', async () => {
    db.user.findUnique.mockResolvedValue(null);
    db.user.create.mockRejectedValue(new Error('Connection lost'));

    await expect(
      createAccount({ name: 'Alice', email: 'alice@example.com', password: 'securePassword1' }),
    ).rejects.toThrow('Connection lost');
  });
});

describe('updateUserPlatforms', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('updates platforms for the given user', async () => {
    db.user.update.mockResolvedValue({});

    await updateUserPlatforms('u1', ['netflix', 'crunchyroll']);

    expect(db.user.update).toHaveBeenCalledWith({
      where: { id: 'u1' },
      data: { platforms: ['netflix', 'crunchyroll'] },
    });
  });
});
