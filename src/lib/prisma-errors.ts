/** Returns true when a Prisma error represents a unique-constraint violation (P2002). */
export function isUniqueConstraintError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && (err as { code?: unknown }).code === 'P2002';
}
