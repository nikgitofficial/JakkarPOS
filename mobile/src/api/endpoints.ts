import { api } from './client';
import type { Bootstrap, CheckoutPayload, Customer, LedgerEntry, LoginResult, Paged, Sale, SalesList, SubscriptionInfo, Summary, Ping, DeviceInfo, PayMethod, Picklist, Reconciliation, RemitPreview, StockCardSummary, StockCardDetail, StockVan } from './types';

export const login = (email: string, password: string) => api<LoginResult>('POST', '/auth/login', { auth: false, body: { email: email.trim().toLowerCase(), password, app: 'mobile' } });
export const register = (b: { name: string; email: string; password: string; phone?: string; subAdminCode?: string; requestedPlan: 'MONTHLY' | 'YEARLY' }) =>
  api<{ status: string; message: string }>('POST', '/auth/register', { auth: false, body: { role: 'USER', ...b, email: b.email.trim().toLowerCase() } });
export const logoutRemote = (refreshToken: string) => api('POST', '/auth/logout', { auth: false, body: { refreshToken }, timeoutMs: 5000 });
export const changePassword = (currentPassword: string, newPassword: string) => api('POST', '/auth/change-password', { body: { currentPassword, newPassword } });

export const getSubscription = () => api<SubscriptionInfo>('GET', '/mobile/subscription');
export const getBootstrap = () => api<Bootstrap>('GET', '/mobile/bootstrap');
export const postSale = (p: CheckoutPayload) => api<{ sale: Sale; replayed: boolean }>('POST', '/mobile/sales', { body: p });
export const listSales = (from: string, to: string, page = 1) => api<SalesList>('GET', '/mobile/sales', { query: { from, to, page, pageSize: 50 } });
export const getSale = (id: string) => api<Sale>('GET', `/mobile/sales/${id}`);
export const voidSale = (id: string, reason: string) => api<Sale>('POST', `/mobile/sales/${id}/void`, { body: { reason } });
export const getSummary = (from: string, to: string) => api<Summary>('GET', '/mobile/summary', { query: { from, to } });

export const listCustomers = (search?: string) => api<Paged<Customer>>('GET', '/mobile/customers', { query: { search, pageSize: 200 } });
export const createCustomer = (b: { name: string; phone?: string; address?: string; tin?: string }) => api<Customer>('POST', '/mobile/customers', { body: b });
export const getLedger = (id: string) => api<{ customer: Customer; entries: LedgerEntry[] }>('GET', `/mobile/customers/${id}/ledger`);
export const collectPayment = (id: string, b: { amountCents: number; method: Exclude<PayMethod, 'CREDIT'>; reference?: string; note?: string }) =>
  api<{ balanceCents: number }>('POST', `/mobile/customers/${id}/payments`, { body: b });

export const postLocation = (pings: Ping[]) => api<{ saved: number; sharing?: boolean }>('POST', '/mobile/location', { body: { pings } });
export const startTracking = (b: { device?: DeviceInfo; resume?: boolean }) =>
  api<{ sessionId: string; startedAt: string; resumed: boolean }>('POST', '/mobile/tracking/start', { body: b });
export const stopTracking = (reason: 'driver' | 'logout' = 'driver') =>
  api<{ ok: true; closed: boolean }>('POST', '/mobile/tracking/stop', { body: { reason }, timeoutMs: 8000 });
export const trackingStatus = () => api<{ sharing: boolean; sessionId: string | null; startedAt: string | null; lastFixAt: string | null }>('GET', '/mobile/tracking/status');

export const listPicklists = () => api<{ items: Picklist[] }>('GET', '/mobile/picklists');
export const getPicklist = (id: string) => api<Picklist>('GET', `/mobile/picklists/${id}`);
export const receivePicklist = (id: string) => api<Picklist>('POST', `/mobile/picklists/${id}/receive`, { body: {} });

export const listReconciliations = () => api<{ items: Reconciliation[] }>('GET', '/mobile/reconciliations');
export const getReconciliation = (id: string) => api<Reconciliation>('GET', `/mobile/reconciliations/${id}`);
export const getRemitPreview = () => api<RemitPreview>('GET', '/mobile/reconciliations/preview');
export const submitReconciliation = (b: { cashCents?: number; note?: string; lines: { itemId: string; countedPcs: number; action: 'RETURN' | 'KEEP' }[] }) => api<Reconciliation>('POST', '/mobile/reconciliations', { body: b });
export const cancelReconciliation = (id: string) => api<Reconciliation>('POST', `/mobile/reconciliations/${id}/cancel`, { body: {} });

export const getStockCardSummary = (from: string, to: string) => api<{ items: StockCardSummary[]; van?: StockVan; asOf?: string }>('GET', '/mobile/stock-card', { query: { from, to } });
export const getStockCard = (itemId: string, from: string, to: string) => api<StockCardDetail>('GET', '/mobile/stock-card', { query: { itemId, from, to } });


