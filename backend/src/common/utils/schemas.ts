import { z } from 'zod';

export const uuid = z.string().uuid();
export const idParam = z.object({ id: uuid });
export type IdParam = z.infer<typeof idParam>;

export const pageQuery = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(200).default(25),
});
export type PageQuery = z.infer<typeof pageQuery>;
export const pageOut = (total: number, p: PageQuery) => ({
  page: p.page,
  pageSize: p.pageSize,
  total,
  totalPages: Math.max(1, Math.ceil(total / p.pageSize)),
});
export const offsetOf = (p: PageQuery) => (p.page - 1) * p.pageSize;

/** Escapes LIKE metacharacters so user input is a literal substring ("50%_off" can't become a wildcard). */
export const likeTerm = (s: string) => `%${s.replace(/[\\%_]/g, '\\$&')}%`;

/** For PATCH: '' or null CLEARS the field (stored as NULL); omitted = unchanged. */
export const clearable = (n: number) =>
  z.string().trim().max(n).nullable().optional().transform((v) => (v === '' ? null : v));
/** Optional text where an empty string means "not provided". */
export const optStr = (n: number) => z.string().trim().max(n).optional().or(z.literal('').transform(() => undefined));
