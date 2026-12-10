/** Money is always integer centavos. */
export function formatPeso(cents: number, opts: { sign?: boolean } = {}): string {
  const neg = cents < 0;
  const abs = Math.abs(Math.round(cents));
  const pesos = Math.floor(abs / 100);
  const c = abs % 100;
  const body = pesos.toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',') + '.' + String(c).padStart(2, '0');
  return `${neg ? '-' : opts.sign ? '+' : ''}₱${body}`;
}

/** "1,250.50" | "12" | "₱12.5" -> centavos, or null when invalid / empty. */
export function parsePesoToCents(input: string): number | null {
  const s = input.replace(/[₱,\s]/g, '');
  if (!/^\d+(\.\d{0,2})?$/.test(s)) return null;
  const [p, c = ''] = s.split('.');
  return Number(p) * 100 + Number(c.padEnd(2, '0') || '0');
}

export const centsToInput = (cents: number) => (cents % 100 === 0 ? String(cents / 100) : (cents / 100).toFixed(2));
