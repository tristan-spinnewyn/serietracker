import NextAuth, { CredentialsSignin } from 'next-auth';
import Credentials from 'next-auth/providers/credentials';
import { compare } from 'bcryptjs';
import { z } from 'zod';
import { db } from '@/lib/db';
import { authConfig } from '@/lib/auth.config';
import { emailSchema, passwordSchema } from '@/lib/validation';
import { consumeRateLimit, getClientIp, RATE_LIMITS } from '@/lib/rate-limit';

// Valid cost-12 bcrypt hash used when an email does not exist, so response timing
// cannot be used to enumerate registered accounts.
const DUMMY_BCRYPT_HASH = '$2b$12$C6UzMDM.H6dfI/f/IKxGhu6N7R7T8T0dQ0F8x9y2Z3a4b5c6d7e8f';

const loginSchema = z.object({
  email: emailSchema,
  password: passwordSchema,
});

class RateLimitedSignin extends CredentialsSignin {
  code = 'rate_limited';
}

function assertLoginAllowed(email: string, request: Request | undefined) {
  const ip = request ? getClientIp(request.headers) : 'unknown';
  // Check the IP bucket first so an already-blocked IP cannot pollute email buckets
  const byIp = consumeRateLimit(`login:ip:${ip}`, RATE_LIMITS.loginPerIp);
  if (!byIp.allowed) throw new RateLimitedSignin();

  // Scope per-email attempts to (ip, email) so one attacker cannot lock a victim out globally
  const byIpAndEmail = consumeRateLimit(`login:ip-email:${ip}:${email.toLowerCase()}`, RATE_LIMITS.loginPerEmail);
  if (!byIpAndEmail.allowed) throw new RateLimitedSignin();
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  ...authConfig,
  callbacks: {
    ...authConfig.callbacks,
    // Server-only (needs the DB, unlike the proxy's callbacks in auth.config):
    // a token whose version is behind the user's, or whose user is gone, is revoked.
    async jwt({ token, user }) {
      if (user) {
        token.id = user.id;
        token.sessionVersion = user.sessionVersion;
        return token;
      }
      if (!token.id) return token;

      const current = await db.user.findUnique({
        where: { id: token.id },
        select: { sessionVersion: true },
      });
      // Tokens issued before versioning existed carry no version: treat them as 0
      if (!current || current.sessionVersion !== (token.sessionVersion ?? 0)) return null;
      return token;
    },
  },
  providers: [
    Credentials({
      async authorize(credentials, request) {
        const parsed = loginSchema.safeParse(credentials);
        if (!parsed.success) return null;

        const { email, password } = parsed.data;
        assertLoginAllowed(email, request);

        const user = await db.user.findUnique({ where: { email } });
        if (!user) {
          await compare(password, DUMMY_BCRYPT_HASH);
          return null;
        }

        const valid = await compare(password, user.passwordHash);
        if (!valid) return null;

        return { id: user.id, email: user.email, name: user.name, sessionVersion: user.sessionVersion };
      },
    }),
  ],
});
