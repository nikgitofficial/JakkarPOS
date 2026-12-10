export const TZ = 'Asia/Manila';

/** integer centavos -> "₱1,234.50" */
export function peso(cents: number | null | undefined, opts: { plain?: boolean } = {}): string {
  const n = (cents ?? 0) / 100;
  const s = new Intl.NumberFormat('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Math.abs(n));
  return `${n < 0 ? '-' : ''}${opts.plain ? '' : '₱'}${s}`;
}
export const num = (n: number | null | undefined) => new Intl.NumberFormat('en-PH').format(n ?? 0);

const dtf = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, year: 'numeric', month: 'short', day: '2-digit', hour: 'numeric', minute: '2-digit' });
const tf = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, hour: 'numeric', minute: '2-digit' });
const df = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, year: 'numeric', month: 'short', day: '2-digit' });
export const fmtDateTime = (v: string | Date | null | undefined) => (v ? dtf.format(new Date(v)) : '—');
export const fmtTime = (v: string | Date | null | undefined) => (v ? tf.format(new Date(v)) : '—');
export const fmtDate = (v: string | Date | null | undefined) => (v ? df.format(new Date(v)) : '—');

export function ago(v: string | Date | null | undefined): string {
  if (!v) return 'never';
  const s = Math.max(0, Math.round((Date.now() - new Date(v).getTime()) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  return `${Math.floor(s / 86400)} d ago`;
}

/** Today in Manila as YYYY-MM-DD (Philippines has no DST: UTC+8). */
export const todayYmd = () => new Date(Date.now() + 8 * 3600_000).toISOString().slice(0, 10);
export function addDays(ymd: string, n: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y!, m! - 1, d! + n)).toISOString().slice(0, 10);
}
export type Range = { from: string; to: string };
export const presets: { label: string; get: () => Range }[] = [
  { label: 'Today', get: () => ({ from: todayYmd(), to: todayYmd() }) },
  { label: '7 days', get: () => ({ from: addDays(todayYmd(), -6), to: todayYmd() }) },
  {
    label: 'This month',
    get: () => { const t = todayYmd(); return { from: t.slice(0, 8) + '01', to: t }; },
  },
  {
    label: 'Last month',
    get: () => {
      const t = todayYmd(); const first = t.slice(0, 8) + '01';
      const to = addDays(first, -1);
      return { from: to.slice(0, 8) + '01', to };
    },
  },
];
export const defaultRange = (): Range => presets[1]!.get();

/** pcs -> "2 box + 5 pcs" */
export function boxesPcs(pcs: number, perBox: number): string {
  if (perBox <= 1) return `${num(pcs)} pcs`;
  const b = Math.floor(pcs / perBox); const r = pcs % perBox;
  if (b === 0) return `${r} pcs`;
  return r ? `${b} box + ${r} pcs` : `${b} box`;
}

export const PAY_LABEL: Record<string, string> = { CASH: 'Cash', GCASH: 'GCash', MAYA: 'Maya', CARD: 'Card', CREDIT: 'Credit (utang)' };

/** Plain-words explanations for backend error codes. */
const FRIENDLY: Record<string, string> = {
  USER_NOT_APPROVED: 'This user is still waiting for super-admin approval. You can load their van once they are approved.',
  NOT_BOXED: 'One of the items is not sold by the box (1 pc per box). Use pieces instead of boxes.',
  INSUFFICIENT_STOCK: 'Not enough stock on the van to take that back. Check the van inventory and reduce the quantity.',
  WAREHOUSE_LOCKED: 'The stock already moved, so the warehouse can no longer be changed. Create a RETURN picklist instead.',
  EMPTY_LINE: 'Every line needs a quantity of at least 1 pc (or 1 box).',
  NOT_DRAFT: 'That action is only available while the picklist is a draft or for delivery. To take stock back from a loaded van, revise it or create a RETURN picklist.',
  NOT_EDITABLE: 'A cancelled picklist cannot be edited.',
  TIN_REQUIRED: 'A VAT-registered taxpayer must enter a TIN.',
  VAN_TAKEN: 'That van number is already used by another of your vans.',
  EMAIL_TAKEN: 'That email address is already registered.',
  DUPLICATE: 'That value (SKU, barcode or name) already exists.',
  CONSTRAINT: 'That change is not allowed: it would make stock go negative.',
  DEFAULT_LIST: 'The default price list cannot be deleted.',
  OVERPAYMENT: 'The payment is more than the customer owes.',
  DUPLICATE_ITEM: 'Each item can only appear once on a count.',
  CREDIT_LIMIT: 'This would put the customer over their credit limit.',
  BAD_CREDENTIALS: 'Wrong email or password.',
  APPROVAL_PENDING: 'Your account is still waiting for super admin approval.',
  WRONG_APP: 'This account cannot sign in here.',
};
export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(FRIENDLY[code] ?? message); }
}
