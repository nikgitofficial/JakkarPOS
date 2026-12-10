import type { StockVan } from '../api/types';

/** "VAN-7 · ABC 1234 · Ben" */
export const vanLine = (v?: StockVan | null) => (v ? [v.vanNumber, v.plateNumber, v.salesman].filter(Boolean).join(' · ') : '');
