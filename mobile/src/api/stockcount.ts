import { api } from './client';
import type { StockVan, StockWarehouse } from './types';

/** Stock on hand = the physical count. qtyPcs is what the app sells from; lastCounted* is the last physical count of that item. */
export interface StockOnHandItem {
  itemId: string; name: string; sku: string | null; barcode: string | null; pcsPerBox: number;
  qtyPcs: number; boxes: number; loosePcs: number; priceCents: number; low: boolean;
  lastCountedPcs: number | null; lastCountedAt: string | null; movementSinceCountPcs: number;
  lastMovementAt?: string | null; warehouse?: StockWarehouse | null;
}
export interface StockOnHand { asOf?: string; van?: StockVan; items: StockOnHandItem[]; totalPcs: number; valueCents: number; lastCountedAt: string | null }

export interface StockCountLine { itemId: string; name: string; pcsPerBox: number; systemPcs: number; countedPcs: number; variancePcs: number }
export interface StockCount {
  id: string; number: string; countedByRole: 'USER' | 'SUB_ADMIN'; note: string | null; createdAt: string;
  lineCount: number; systemPcs: number; countedPcs: number; shortagePcs: number; overagePcs: number; shortageCents: number; overageCents: number;
  lines?: StockCountLine[];
}

export const getStockOnHand = () => api<StockOnHand>('GET', '/mobile/stock-on-hand');
export const submitStockCount = (b: { note?: string; lines: { itemId: string; countedPcs: number }[] }) => api<StockCount>('POST', '/mobile/stock-on-hand/count', { body: b });
export const listStockCounts = () => api<{ items: StockCount[] }>('GET', '/mobile/stock-counts');
export const getStockCount = (id: string) => api<StockCount>('GET', `/mobile/stock-counts/${id}`);
