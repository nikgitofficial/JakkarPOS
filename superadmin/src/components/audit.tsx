import type { Tone } from './ui';

export const ACTIONS = [
  'ACCOUNT_APPROVED', 'ACCOUNT_REJECTED', 'ACCOUNT_DISABLED', 'ACCOUNT_REACTIVATED', 'ACCOUNT_DELETED',
  'SUBSCRIPTION_EXTENDED', 'SUBSCRIPTION_REDUCED', 'SUBSCRIPTION_REVOKED',
  'USER_ASSIGNED', 'USER_CREATED_PENDING', 'USER_PASSWORD_RESET',
  'CREDIT_ADJUSTED', 'PICKLIST_ISSUED', 'STOCK_ADJUSTED', 'TAX_PROFILE_UPDATED',
];

export function actionTone(a: string): Tone {
  if (/APPROVED|REACTIVATED|EXTENDED/.test(a)) return 'green';
  if (/REJECTED|DELETED|REVOKED|DISABLED|REDUCED/.test(a)) return 'red';
  if (/ADJUSTED|RESET/.test(a)) return 'amber';
  return 'blue';
}

export function DetailsText({ details }: { details: Record<string, unknown> | null }) {
  if (!details || Object.keys(details).length === 0) return <span className="text-slate-400">—</span>;
  const text = Object.entries(details).filter(([, v]) => v !== null && v !== undefined && v !== '')
    .map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : String(v)}`).join(' · ');
  return <span className="break-words text-xs text-slate-600">{text || '—'}</span>;
}
