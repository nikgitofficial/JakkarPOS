/** Statement of account maths: pure, so it can be tested without a database. All amounts are integer centavos. */
export interface StatementRow { amountCents: number; saleId?: string | null; createdAt: Date }
export interface Aging { current: number; d31to60: number; d61to90: number; over90: number }

const DAY_MS = 86_400_000;

/**
 * Ages what is still unpaid at `asOf`. A credit that belongs to a sale (a void) cancels that sale's charge first;
 * every other credit (payments, write-offs) pays the oldest charges first. Rows must be oldest first.
 */
export function ageBalance(rows: StatementRow[], asOf: Date): Aging {
  const open = rows.filter((r) => r.amountCents > 0).map((r) => ({ left: r.amountCents, saleId: r.saleId ?? null, at: r.createdAt }));
  let unapplied = 0;
  for (const r of rows) {
    if (r.amountCents >= 0) continue;
    let credit = -r.amountCents;
    if (r.saleId) {
      for (const d of open) {
        if (d.saleId !== r.saleId) continue;
        const used = Math.min(d.left, credit);
        d.left -= used;
        credit -= used;
      }
    }
    unapplied += credit;
  }
  const aging: Aging = { current: 0, d31to60: 0, d61to90: 0, over90: 0 };
  for (const d of open) {
    const used = Math.min(d.left, unapplied);
    unapplied -= used;
    const left = d.left - used;
    if (!left) continue;
    const days = Math.floor((asOf.getTime() - d.at.getTime()) / DAY_MS);
    aging[days <= 30 ? 'current' : days <= 60 ? 'd31to60' : days <= 90 ? 'd61to90' : 'over90'] += left;
  }
  return aging;
}
