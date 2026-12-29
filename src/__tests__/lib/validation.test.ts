import { describe, it, expect } from 'vitest';
import {
  idSchema,
  emailSchema,
  passwordSchema,
  anilistUsernameSchema,
  idListSchema,
  isSafeHttpsUrl,
} from '@/lib/validation';

describe('validation helpers', () => {
  describe('idSchema', () => {
    it('accepts non-empty strings up to 64 characters', () => {
      expect(idSchema.parse('c12345')).toBe('c12345');
      expect(idSchema.parse('a'.repeat(64))).toBe('a'.repeat(64));
    });

    it('rejects empty strings and strings over 64 characters', () => {
      expect(idSchema.safeParse('').success).toBe(false);
      expect(idSchema.safeParse('a'.repeat(65)).success).toBe(false);
    });
  });

  describe('emailSchema', () => {
    it('trims and lowercases valid emails', () => {
      expect(emailSchema.parse('  Alice.Smith@Example.COM  ')).toBe('alice.smith@example.com');
    });

    it('rejects invalid email formats', () => {
      expect(emailSchema.safeParse('not-an-email').success).toBe(false);
      expect(emailSchema.safeParse('').success).toBe(false);
    });
  });

  describe('passwordSchema', () => {
    it('accepts passwords between 8 and 72 characters', () => {
      expect(passwordSchema.parse('12345678')).toBe('12345678');
      expect(passwordSchema.parse('p'.repeat(72))).toBe('p'.repeat(72));
    });

    it('rejects passwords shorter than 8 or longer than 72 characters', () => {
      expect(passwordSchema.safeParse('1234567').success).toBe(false);
      expect(passwordSchema.safeParse('p'.repeat(73)).success).toBe(false);
    });
  });

  describe('anilistUsernameSchema', () => {
    it('trims valid usernames up to 50 characters', () => {
      expect(anilistUsernameSchema.parse('  otaku_42  ')).toBe('otaku_42');
      expect(anilistUsernameSchema.parse('u'.repeat(50))).toBe('u'.repeat(50));
    });

    it('rejects empty/whitespace-only usernames and usernames over 50 characters', () => {
      expect(anilistUsernameSchema.safeParse('   ').success).toBe(false);
      expect(anilistUsernameSchema.safeParse('u'.repeat(51)).success).toBe(false);
    });
  });

  describe('idListSchema', () => {
    it('validates arrays of ids bounded by max', () => {
      const schema = idListSchema(2);
      expect(schema.parse(['a', 'b'])).toEqual(['a', 'b']);
      expect(schema.safeParse(['a', 'b', 'c']).success).toBe(false);
      expect(schema.safeParse(['']).success).toBe(false);
    });
  });

  describe('isSafeHttpsUrl', () => {
    it('returns true only for valid https URLs', () => {
      expect(isSafeHttpsUrl('https://crunchyroll.com/series/123')).toBe(true);
      expect(isSafeHttpsUrl('http://example.com')).toBe(false);
      expect(isSafeHttpsUrl('javascript:alert(1)')).toBe(false);
      expect(isSafeHttpsUrl('data:text/html,hi')).toBe(false);
      expect(isSafeHttpsUrl('not a url')).toBe(false);
    });
  });
});
