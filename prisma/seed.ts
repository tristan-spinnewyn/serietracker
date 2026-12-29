import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { Pool } from 'pg';
import { hash } from 'bcryptjs';

const pool = new Pool({ connectionString: process.env.DATABASE_URL });
const adapter = new PrismaPg(pool);
const db = new PrismaClient({ adapter });

interface SeedUser {
  name: string;
  email: string;
  color: string;
  initials: string;
}

const DEFAULT_USERS: SeedUser[] = [
  { name: 'Alice', email: 'alice@example.com', color: '#A855F7', initials: 'AL' },
  { name: 'Bob',   email: 'bob@example.com',   color: '#FB7185', initials: 'BO' },
];

function loadSeedUsers(): SeedUser[] {
  const raw = process.env.SEED_USERS;
  if (!raw) return DEFAULT_USERS;

  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    throw new Error('SEED_USERS must be a non-empty JSON array of { name, email, color, initials }');
  }

  return parsed.map((entry, idx) => {
    if (
      !entry ||
      typeof entry !== 'object' ||
      typeof (entry as Record<string, unknown>).name !== 'string' ||
      typeof (entry as Record<string, unknown>).email !== 'string' ||
      typeof (entry as Record<string, unknown>).color !== 'string' ||
      typeof (entry as Record<string, unknown>).initials !== 'string'
    ) {
      throw new Error(`Invalid SEED_USERS entry at index ${idx}`);
    }
    const { name, email, color, initials } = entry as SeedUser;
    return { name, email: email.trim().toLowerCase(), color, initials };
  });
}

async function main() {
  console.log('Seeding...');

  const password = process.argv[2];
  if (!password) {
    console.error('Usage: npm run db:seed <password>');
    process.exit(1);
  }

  const passwordHash = await hash(password, 12);
  const users = loadSeedUsers();

  for (const u of users) {
    await db.user.upsert({
      where:  { email: u.email },
      update: { name: u.name, color: u.color, initials: u.initials },
      create: { ...u, passwordHash },
    });
    console.log(`  ✓ ${u.name} <${u.email}>`);
  }

  console.log('\nAccounts created. Sign in at /login.');
}

main()
  .catch(e => { console.error(e); process.exit(1); })
  .finally(() => db.$disconnect());
