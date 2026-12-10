const TZ = 'Asia/Manila';

const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP', minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Money is stored as integer centavos. */
export const money = (centavos: number | null | undefined) => peso.format((centavos ?? 0) / 100);

const dt = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const d = new Intl.DateTimeFormat('en-PH', { timeZone: TZ, year: 'numeric', month: 'short', day: 'numeric' });

export const fmtDateTime = (v: string | null | undefined) => (v ? dt.format(new Date(v)) : '—');
export const fmtDate = (v: string | null | undefined) => (v ? d.format(new Date(v)) : '—');

export const titleCase = (s: string) => s.toLowerCase().replace(/_/g, ' ').replace(/^\w/, (c) => c.toUpperCase());
