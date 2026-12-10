import { z } from 'zod';
import { withDateRange } from '../common/utils/dates';
import { pageQuery, uuid } from '../common/utils/schemas';

const format = z.enum(['json', 'csv']).default('json');
export const reportQuery = withDateRange({ userId: uuid.optional(), format });
export const salesQuery = withDateRange({
  ...pageQuery.shape,
  userId: uuid.optional(),
  status: z.enum(['COMPLETED', 'VOIDED']).optional(),
  search: z.string().trim().max(80).optional(),
  format,
});
export type ReportQuery = z.infer<typeof reportQuery>;
export type SalesQuery = z.infer<typeof salesQuery>;
