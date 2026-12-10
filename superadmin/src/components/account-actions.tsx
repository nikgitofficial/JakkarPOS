'use client';
import type { Account, Plan } from '@/lib/types';
import { ApproveDialog, AssignDialog, DeleteDialog, DurationDialog, ReasonDialog, RejectDialog } from './dialogs';

export type ActionKey = 'approve' | 'reject' | 'extend' | 'reduce' | 'revoke' | 'disable' | 'assign' | 'delete';

type Target = Pick<Account, 'id' | 'name' | 'email' | 'role' | 'parentId' | 'parentName'> & { requestedPlan?: Plan | null };

/** All the modal flows of the account detail page, mounted once. */
export function ActionDialogs({ active, account, plan, onClose, onDone }: {
  active: ActionKey | null; account: Target; plan: Plan | null; onClose: () => void; onDone: (k: ActionKey) => void;
}) {
  const done = (k: ActionKey) => () => onDone(k);
  return (
    <>
      <ApproveDialog account={active === 'approve' ? account : null} onClose={onClose} onDone={done('approve')} />
      <RejectDialog account={active === 'reject' ? account : null} onClose={onClose} onDone={done('reject')} />
      <DurationDialog mode={active === 'extend' ? 'extend' : active === 'reduce' ? 'reduce' : null} account={account} defaultPlan={plan}
        onClose={onClose} onDone={done(active === 'reduce' ? 'reduce' : 'extend')} />
      <ReasonDialog open={active === 'revoke'} title="Revoke access" confirmLabel="Revoke" danger path={`accounts/${account.id}/revoke`}
        intro={<>Revoke <b>{account.name}</b>'s subscription access? They will be blocked until you extend it again.</>}
        successMsg="Access revoked" onClose={onClose} onDone={done('revoke')} />
      <ReasonDialog open={active === 'disable'} title="Disable account" confirmLabel="Disable" danger optional path={`accounts/${account.id}/disable`}
        intro={<>Disable <b>{account.name}</b>? They are signed out and cannot log in until reactivated.</>}
        successMsg="Account disabled" onClose={onClose} onDone={done('disable')} />
      <AssignDialog open={active === 'assign'} account={account} onClose={onClose} onDone={done('assign')} />
      <DeleteDialog open={active === 'delete'} account={account} onClose={onClose} onDone={done('delete')} />
    </>
  );
}
