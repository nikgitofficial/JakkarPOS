import type { DiscountType, TaxType, VatCategory } from '../lib/tax';

export type PayMethod = 'CASH' | 'GCASH' | 'MAYA' | 'CARD' | 'CREDIT';
export type Uom = 'PC' | 'BOX';

export interface Account {
  id: string; role: string; email: string; name: string; phone: string | null; address: string | null;
  businessName: string | null; parentId: string | null; approvalStatus: string; accessStatus: string;
}
export interface Subscription {
  status: string; daysLeft: number; hasAccess: boolean; plan: 'MONTHLY' | 'YEARLY' | null;
  startedAt: string | null; endsAt: string | null; requestedPlan: string | null;
}
export interface SubscriptionInfo extends Subscription {
  prices: { MONTHLY: number; YEARLY: number }; paymentInstructions: string; supportContact: string | null;
}
export interface LoginResult { accessToken: string; refreshToken: string; account: Account; subscription: Subscription | null }

export interface Van {
  vanNumber: string | null; plateNumber: string | null; salesmanName: string | null; driverName: string | null;
  helperName: string | null; route: string | null; invoicePrefix: string | null;
}
export interface TaxProfile {
  registeredName: string | null; tradeName: string | null; tin: string | null; branchCode: string | null; registeredAddress: string | null;
  taxType: TaxType; vatRateBps: number; pctTaxRateBps: number; atpNo: string | null; atpDate: string | null;
  ptuNo: string | null; accreditationNo: string | null; invoiceFooter: string | null;
}
export interface Item {
  id: string; name: string; sku: string | null; barcode: string | null; category: string | null; unit: string; pcsPerBox: number;
  pricePcCents: number; priceBoxCents: number; vatCategory: VatCategory; qtyPcs: number; lowStockThreshold: number;
}
export interface Customer {
  id: string; name: string; phone: string | null; address: string | null; tin: string | null;
  creditLimitCents: number; balanceCents: number;
}
export interface Bootstrap {
  user: { id: string; name: string; email: string };
  van: Van | null;
  business: { name: string; phone: string | null } | null;
  tax: TaxProfile | null;
  items: Item[]; customers: Customer[]; linkedToSubAdmin: boolean; serverTime: string;
}

export interface CheckoutPayload {
  clientId: string;
  customerId?: string;
  lines: { itemId: string; uom: Uom; qty: number }[];
  payments: { method: PayMethod; amountCents: number; reference?: string }[];
  discount: { type: DiscountType; idNo?: string; holderName?: string; manualCents?: number };
  note?: string; soldAt?: string; lat?: number; lng?: number;
}

export interface SaleLine {
  id?: string; itemId: string; name: string; uom: Uom; uomQty: number; qtyPcs: number;
  unitPriceCents: number; lineTotalCents: number; vatCategory: VatCategory;
}
export interface Sale {
  id: string; clientId: string; invoiceNo: number; invoiceLabel: string; status: 'COMPLETED' | 'VOIDED';
  userId: string; salesman?: string; vanNumber?: string;
  customerId: string | null; customerName: string | null; customerTin: string | null;
  taxType: TaxType; vatRateBps: number;
  discountType: DiscountType; discountIdNo: string | null; discountHolder: string | null;
  grossCents: number; discountCents: number; totalCents: number;
  vatableSalesCents: number; vatCents: number; vatExemptSalesCents: number; zeroRatedSalesCents: number; nonVatSalesCents: number;
  note: string | null; lat: number | null; lng: number | null; soldAt: string; voidedAt: string | null; voidReason: string | null;
  lines?: SaleLine[];
  payments?: { method: PayMethod; amountCents: number; reference: string | null }[];
}
export interface Paged<T> { items: T[]; page: number; pageSize: number; total: number; totalPages: number }
export interface SalesList extends Paged<Sale> { totalCents: number; range: { from: string; to: string } }

export interface ReconRow {
  itemId: string; name: string; pcsPerBox: number; priceCents: number; beginning: number; loaded: number; returned: number;
  sold: number; adjustments: number; ending: number;
}
export interface Summary {
  range: { from: string; to: string };
  sales: { count: number; grossCents: number; discountCents: number; totalCents: number; avgSaleCents: number; voidedCount: number; voidedCents: number };
  byPayment: { method: PayMethod; totalCents: number; count: number }[];
  byDay: { day: string; count: number; totalCents: number }[];
  products: { itemId: string; name: string; qtyPcs: number; boxes: number; loosePcs: number; salesCents: number }[];
  inventory: {
    totals: { beginning: number; loaded: number; returned: number; sold: number; adjustments: number; ending: number; endingValueCents: number; beginningValueCents: number };
    items: ReconRow[];
  };
}
export interface LedgerEntry {
  id: string; type: 'CHARGE' | 'PAYMENT' | 'ADJUSTMENT'; amountCents: number; balanceAfterCents: number;
  method: string | null; reference: string | null; note: string | null; invoice: string | null; createdAt: string;
}
export interface Ping {
  lat: number; lng: number; accuracyM?: number; speedMps?: number; heading?: number; batteryPct?: number; recordedAt: string;
}
/** Sent with "Start sharing" so the sub-admin's session log shows which phone was used. */
export interface DeviceInfo {
  name?: string | null; brand?: string | null; model?: string | null; osName?: string | null; osVersion?: string | null; appVersion?: string | null;
}

/** Which van the stock belongs to, and a warehouse it was loaded from / unloaded into. */
export interface StockVan { userId: string; vanNumber: string | null; plateNumber: string | null; salesman: string | null; route: string | null }
export interface StockWarehouse { id: string; name: string }
export interface StockCardSummary { lastMovementAt?: string | null; warehouse?: StockWarehouse | null; itemId: string; name: string; pcsPerBox: number; openingPcs: number; inPcs: number; outPcs: number; closingPcs: number; movements: number }
export interface StockCardEntry { warehouse?: StockWarehouse | null; id: string; at: string; reason: 'PICKLIST' | 'RETURN' | 'SALE' | 'VOID' | 'ADJUSTMENT'; label: string; reference: string | null; inPcs: number; outPcs: number; balancePcs: number }
export interface StockCardDetail { van?: StockVan; item: { itemId: string; name: string; pcsPerBox: number }; openingPcs: number; totalIn: number; totalOut: number; closingPcs: number; entries: StockCardEntry[] }
export interface ReconLine {
  itemId: string; name: string; pcsPerBox: number; expectedPcs: number; countedPcs: number; action: 'RETURN' | 'KEEP';
  systemPcs: number | null; variancePcs: number; returnPcs: number;
  priceCents: number | null; boxPriceCents: number | null; valueCents: number | null; differenceValueCents: number | null;
}
export interface RemitMoney {
  salesCount: number; grossCents: number; discountCents: number; totalCents: number; expectedCashCents: number;
  byMethod: Record<PayMethod, number>;
  soldItems: { itemId: string; name: string; pcsPerBox: number; qtyPcs: number; amountCents: number }[];
  collections: { count: number; totalCents: number; cashCents: number; list: { customer: string; method: PayMethod; reference: string | null; amountCents: number }[] };
}
export interface Remittance extends Partial<RemitMoney> {
  salesCount: number; totalCents: number; expectedCashCents: number;
  declaredCashCents: number | null; receivedCashCents: number | null; differenceCents: number | null;
}
export interface RemitPreview {
  money: RemitMoney;
  stock: { itemId: string; name: string; pcsPerBox: number; qtyPcs: number; priceCents: number; boxPriceCents: number; valueCents: number }[];
  stockValueCents: number;
}
export interface Reconciliation {
  id: string; number: string; status: 'PENDING' | 'COMPLETED' | 'REJECTED' | 'CANCELLED'; submittedBy: 'USER' | 'SUB_ADMIN';
  note: string | null; reviewNote: string | null; createdAt: string; completedAt: string | null;
  lineCount: number; expectedPcs: number; countedPcs: number; returnPcs: number; shortagePcs: number; overagePcs: number; lines?: ReconLine[];
  remittance: Remittance | null;
  stockValue: { countedCents: number; keepCents: number; returnCents: number; shortageCents: number; overageCents: number } | null;
}
export interface PicklistLine { itemId: string; name: string; boxes: number; pcs: number; pcsPerBox: number; qtyPcs: number }
export interface Picklist {
  id: string; number: string; kind: 'LOAD' | 'RETURN'; status: 'FOR_DELIVERY' | 'ISSUED'; note: string | null; revision: number;
  createdAt: string; issuedAt: string | null; forDeliveryAt: string | null; receivedAt: string | null; revisedAt: string | null;
  totalPcs?: number; lineCount?: number; lines?: PicklistLine[];
}


