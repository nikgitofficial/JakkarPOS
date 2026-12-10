'use client';
import { useEffect, useState, type ReactNode } from 'react';
import { api, qs } from '@/lib/api';
import type { Account, AccountListItem, Paged, Plan, Unit } from '@/lib/types';
import { Alert, Button, Field, Modal, inputCls, useToast } from './ui';

/** Shared submit plumbing: busy flag, inline error, toast on success. */
function useAction(onDone: () => void, successMsg: string) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  async function run(path: string, body: unknown) {
    setBusy(true); setError(null);
    try {
      await api(path, { method: 'POST', body });
      toast.success(successMsg);
      onDone();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  return { busy, error, run, setError };
}

type Target = Pick<Account, 'id' | 'name' | 'email' | 'role'> & { requestedPlan?: Plan | null; parentId?: string | null; parentName?: string | null };

// ───────── Approve ─────────
export function ApproveDialog({ account, onClose, onDone }: { account: Target | null; onClose: () => void; onDone: () => void }) {
  return account ? <ApproveInner key={account.id} account={account} onClose={onClose} onDone={onDone} /> : null;
}

function ApproveInner({ account, onClose, onDone }: { account: Target; onClose: () => void; onDone: () => void }) {
  const isUser = account.role === 'USER';
  const [plan, setPlan] = useState<Plan>(account.requestedPlan ?? 'MONTHLY');
  const [custom, setCustom] = useState(false);
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<Unit>('months');
  const [paid, setPaid] = useState(false);
  const [ref, setRef] = useState('');
  const [parent, setParent] = useState(account.parentId ?? '');
  const [admins, setAdmins] = useState<AccountListItem[] | null>(null);
  const { busy, error, run } = useAction(onDone, `${account.name} approved`);

  useEffect(() => {
    if (!isUser) return;
    api<Paged<AccountListItem>>(`accounts${qs({ role: 'SUB_ADMIN', approval: 'APPROVED', pageSize: 200 })}`)
      .then((d) => setAdmins(d.items)).catch(() => setAdmins([]));
  }, [isUser]);

  function submit() {
    if (!isUser) return run(`accounts/${account.id}/approve`, {});
    const body: Record<string, unknown> = { plan, paymentConfirmed: true };
    if (custom) { body.amount = Math.max(1, Math.floor(Number(amount) || 1)); body.unit = unit; }
    if (ref.trim()) body.paymentRef = ref.trim();
    if (parent !== (account.parentId ?? '')) body.parentId = parent || null; // only when changed
    return run(`accounts/${account.id}/approve`, body);
  }

  return (
    <Modal
      open title={isUser ? 'Approve user & grant subscription' : 'Approve sub-admin'} onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" onClick={submit} loading={busy} disabled={isUser && !paid}>Approve</Button></>}
    >
      <p className="text-sm text-slate-600"><b>{account.name}</b> · {account.email}</p>
      {error && <Alert>{error}</Alert>}
      {!isUser ? (
        <p className="text-sm text-slate-600">Approving lets this sub-admin sign in to the sub-admin site and manage their own users.</p>
      ) : (
        <>
          <Field label="Plan" hint={account.requestedPlan ? `Requested: ${account.requestedPlan}` : undefined}>
            {(id) => <select id={id} className={inputCls} value={plan} onChange={(e) => setPlan(e.target.value as Plan)}><option value="MONTHLY">Monthly (30 days)</option><option value="YEARLY">Yearly (365 days)</option></select>}
          </Field>
          <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={custom} onChange={(e) => setCustom(e.target.checked)} /> Custom duration instead of the plan default</label>
          {custom && (
            <div className="flex gap-2">
              <input aria-label="Amount" type="number" min={1} className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} />
              <select aria-label="Unit" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value as Unit)}><option value="days">days</option><option value="months">months</option><option value="years">years</option></select>
            </div>
          )}
          <Field label="Assign to sub-admin" hint="Optional. Leave as is to keep the current owner.">
            {(id) => (
              <select id={id} className={inputCls} value={parent} onChange={(e) => setParent(e.target.value)} disabled={!admins}>
                <option value="">{admins ? 'No sub-admin (direct)' : 'Loading…'}</option>
                {account.parentId && !admins?.some((a) => a.id === account.parentId) && <option value={account.parentId}>{account.parentName ?? 'Current sub-admin'}</option>}
                {admins?.map((a) => <option key={a.id} value={a.id}>{a.businessName ?? a.name} ({a.email})</option>)}
              </select>
            )}
          </Field>
          <Field label="Payment reference" hint="Optional (receipt / GCash ref).">
            {(id) => <input id={id} maxLength={64} className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} />}
          </Field>
          <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            <input type="checkbox" className="mt-0.5" checked={paid} onChange={(e) => setPaid(e.target.checked)} />
            I confirmed payment was received
          </label>
        </>
      )}
    </Modal>
  );
}

// ───────── Reason prompt (reject / revoke / reduce-style) ─────────
export function ReasonDialog({
  open, title, intro, label = 'Reason', confirmLabel, danger, path, extra, minLength = 3, optional, successMsg, onClose, onDone, children,
}: {
  open: boolean; title: string; intro?: ReactNode; label?: string; confirmLabel: string; danger?: boolean; path: string;
  extra?: Record<string, unknown>; minLength?: number; optional?: boolean; successMsg: string; onClose: () => void; onDone: () => void; children?: ReactNode;
}) {
  const [reason, setReason] = useState('');
  const { busy, error, run, setError } = useAction(() => { setReason(''); onDone(); }, successMsg);
  useEffect(() => { if (open) setReason(''); setError(null); }, [open, setError]);
  const valid = optional ? true : reason.trim().length >= minLength;
  const key = reason.trim() ? { reason: reason.trim() } : {};
  return (
    <Modal open={open} title={title} onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant={danger ? 'danger' : 'primary'} loading={busy} disabled={!valid} onClick={() => run(path, { ...extra, ...key })}>{confirmLabel}</Button></>}>
      {intro && <div className="text-sm text-slate-600">{intro}</div>}
      {error && <Alert>{error}</Alert>}
      {children}
      <Field label={label} hint={optional ? 'Optional' : `At least ${minLength} characters`}>
        {(id) => <textarea id={id} rows={3} maxLength={200} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Modal>
  );
}

export function RejectDialog({ account, onClose, onDone }: { account: Target | null; onClose: () => void; onDone: () => void }) {
  return (
    <ReasonDialog
      open={!!account} title="Reject account" confirmLabel="Reject" danger path={`accounts/${account?.id}/reject`}
      intro={<>Reject <b>{account?.name}</b> ({account?.email})? The reason is shown to them when they try to sign in.</>}
      successMsg="Account rejected" onClose={onClose} onDone={onDone}
    />
  );
}

// ───────── Extend / reduce ─────────
export function DurationDialog({
  mode, account, defaultPlan, onClose, onDone,
}: { mode: 'extend' | 'reduce' | null; account: Target; defaultPlan: Plan | null; onClose: () => void; onDone: () => void }) {
  const extend = mode === 'extend';
  const [amount, setAmount] = useState('1');
  const [unit, setUnit] = useState<Unit>('months');
  const [plan, setPlan] = useState<Plan | ''>('');
  const [paid, setPaid] = useState(false);
  const [ref, setRef] = useState('');
  const [note, setNote] = useState('');
  const { busy, error, run, setError } = useAction(onDone, extend ? 'Subscription extended' : 'Subscription reduced');
  useEffect(() => { if (mode) { setAmount('1'); setUnit('months'); setPlan(''); setPaid(false); setRef(''); setNote(''); setError(null); } }, [mode, setError]);

  const n = Math.floor(Number(amount));
  const valid = n >= 1 && (extend ? paid : note.trim().length >= 3);
  function submit() {
    if (extend) {
      const b: Record<string, unknown> = { amount: n, unit, paymentConfirmed: true };
      if (plan) b.plan = plan;
      if (ref.trim()) b.paymentRef = ref.trim();
      if (note.trim()) b.note = note.trim();
      return run(`accounts/${account.id}/extend`, b);
    }
    return run(`accounts/${account.id}/reduce`, { amount: n, unit, reason: note.trim() });
  }
  return (
    <Modal open={!!mode} title={extend ? 'Extend subscription' : 'Reduce subscription'} onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant={extend ? 'primary' : 'danger'} loading={busy} disabled={!valid} onClick={submit}>{extend ? 'Extend' : 'Reduce'}</Button></>}>
      {error && <Alert>{error}</Alert>}
      <div className="flex gap-2">
        <input aria-label="Amount" type="number" min={1} className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value)} />
        <select aria-label="Unit" className={inputCls} value={unit} onChange={(e) => setUnit(e.target.value as Unit)}><option value="days">days</option><option value="months">months (30d)</option><option value="years">years (365d)</option></select>
      </div>
      {extend && (
        <Field label="Plan" hint={`Leave as is to keep ${defaultPlan ?? 'the current plan'}.`}>
          {(id) => <select id={id} className={inputCls} value={plan} onChange={(e) => setPlan(e.target.value as Plan | '')}><option value="">Keep current</option><option value="MONTHLY">Monthly</option><option value="YEARLY">Yearly</option></select>}
        </Field>
      )}
      {extend && <Field label="Payment reference" hint="Optional">{(id) => <input id={id} maxLength={64} className={inputCls} value={ref} onChange={(e) => setRef(e.target.value)} />}</Field>}
      <Field label={extend ? 'Note' : 'Reason'} hint={extend ? 'Optional' : 'Required, at least 3 characters'}>
        {(id) => <input id={id} maxLength={200} className={inputCls} value={note} onChange={(e) => setNote(e.target.value)} />}
      </Field>
      {extend && (
        <label className="flex items-start gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
          <input type="checkbox" className="mt-0.5" checked={paid} onChange={(e) => setPaid(e.target.checked)} /> I confirmed payment was received
        </label>
      )}
    </Modal>
  );
}

// ───────── Assign sub-admin ─────────
export function AssignDialog({ open, account, onClose, onDone }: { open: boolean; account: Target; onClose: () => void; onDone: () => void }) {
  const [admins, setAdmins] = useState<AccountListItem[] | null>(null);
  const [parent, setParent] = useState('');
  const { busy, error, run, setError } = useAction(onDone, 'Assignment updated');
  useEffect(() => {
    if (!open) return;
    setParent(account.parentId ?? ''); setError(null);
    api<Paged<AccountListItem>>(`accounts${qs({ role: 'SUB_ADMIN', approval: 'APPROVED', pageSize: 200 })}`)
      .then((d) => setAdmins(d.items)).catch((e) => { setAdmins([]); setError((e as Error).message); });
  }, [open, account.parentId, setError]);
  return (
    <Modal open={open} title="Assign to sub-admin" onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="primary" loading={busy} disabled={parent === (account.parentId ?? '')} onClick={() => run(`accounts/${account.id}/assign`, { parentId: parent || null })}>Save</Button></>}>
      {error && <Alert>{error}</Alert>}
      <Field label="Sub-admin">
        {(id) => (
          <select id={id} className={inputCls} value={parent} onChange={(e) => setParent(e.target.value)} disabled={!admins}>
            <option value="">{admins ? 'No sub-admin (direct)' : 'Loading…'}</option>
            {admins?.map((a) => <option key={a.id} value={a.id}>{a.businessName ?? a.name} ({a.email})</option>)}
          </select>
        )}
      </Field>
    </Modal>
  );
}

// ───────── Delete ─────────
export function DeleteDialog({ open, account, onClose, onDone }: { open: boolean; account: Target; onClose: () => void; onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [reason, setReason] = useState('');
  const { busy, error, run, setError } = useAction(onDone, 'Account deleted');
  useEffect(() => { if (open) { setEmail(''); setReason(''); setError(null); } }, [open, setError]);
  const match = email.trim().toLowerCase() === account.email.toLowerCase();
  return (
    <Modal open={open} title="Delete account" onClose={onClose} busy={busy}
      footer={<><Button onClick={onClose} disabled={busy}>Cancel</Button><Button variant="danger" loading={busy} disabled={!match} onClick={() => run(`accounts/${account.id}/delete`, { confirmEmail: email.trim(), ...(reason.trim() ? { reason: reason.trim() } : {}) })}>Delete permanently</Button></>}>
      <p className="text-sm text-slate-600">This cannot be undone. Accounts with sales history cannot be deleted (disable them instead).</p>
      {error && <Alert tone="amber">{error}</Alert>}
      <Field label={`Type ${account.email} to confirm`}>{(id) => <input id={id} autoComplete="off" className={inputCls} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
      <Field label="Reason" hint="Optional">{(id) => <input id={id} maxLength={200} className={inputCls} value={reason} onChange={(e) => setReason(e.target.value)} />}</Field>
    </Modal>
  );
}
