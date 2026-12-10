import { z } from 'zod';

/** The business runs on Philippine time (UTC+8, no DST). All "day" boundaries use it. */
export const TZ = 'Asia/Manila';
const OFFSET_MS = 8 * 3_600_000;
const DAY_MS = 86_400_000;

export const ymd = (d: Date) => new Date(d.getTime() + OFFSET_MS).toISOString().slice(0, 10);
export const todayManila = () => ymd(new Date());
/** 'YYYY-MM-DD' (Manila) → the UTC instant that day starts at. */
export const dayStart = (s: string) => new Date(Date.parse(`${s}T00:00:00.000Z`) - OFFSET_MS);
/** exclusive end: start of the NEXT day */
export const dayEndExcl = (s: string) => new Date(dayStart(s).getTime() + DAY_MS);

export const dateStr = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Use YYYY-MM-DD').refine((s) => !Number.isNaN(Date.parse(`${s}T00:00:00Z`)), 'Invalid date');

export interface DateRange { from: string; to: string }
export const rangeBounds = (r: DateRange) => ({ start: dayStart(r.from), end: dayEndExcl(r.to) });

/**
 * Adds ?from=YYYY-MM-DD&to=YYYY-MM-DD (inclusive Manila days) to any query shape.
 * Defaults to the last 7 days; rejects from > to and ranges over one year.
 */
export function withDateRange<T extends z.ZodRawShape>(shape: T) {
  return z
    .object({ ...shape, from: dateStr.optional(), to: dateStr.optional() })
    .transform((v) => {
      const to = v.to ?? todayManila();
      const from = v.from ?? ymd(new Date(dayStart(to).getTime() - 6 * DAY_MS));
      return { ...v, from, to };
    })
    .refine((v) => v.from <= v.to, { message: 'from must be on or before to', path: ['from'] })
    .refine((v) => (dayStart(v.to).getTime() - dayStart(v.from).getTime()) / DAY_MS <= 366, { message: 'Range too large (max 1 year)', path: ['to'] });
}
export const rangeQuery = withDateRange({});

export const singleDay = z.object({ date: dateStr.default(() => todayManila()) });
