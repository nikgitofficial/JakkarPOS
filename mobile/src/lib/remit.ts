/** Value of `pcs` at the van's selling prices: full boxes at the box price, loose pieces at the piece price. Mirrors the backend. */
export const stockValue = (pcs: number, pcsPerBox: number, priceCents: number, boxPriceCents: number) =>
  pcsPerBox > 1 ? Math.floor(pcs / pcsPerBox) * boxPriceCents + (pcs % pcsPerBox) * priceCents : pcs * priceCents;
