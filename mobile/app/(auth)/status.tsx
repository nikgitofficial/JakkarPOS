import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text } from 'react-native';
import { AuthShell } from '../../src/components/AuthShell';
import { Button, Card } from '../../src/components/ui';
import { useAuth, type Blocked } from '../../src/store/auth';
import { C } from '../../src/theme';

const COPY: Record<string, { icon: keyof typeof Ionicons.glyphMap; title: string; text: string; color: string }> = {
  APPROVAL_PENDING: { icon: 'hourglass-outline', title: 'Waiting for approval', text: 'Your account is still being reviewed. We will let your sub-admin know. Try logging in again later.', color: C.warn },
  APPROVAL_REJECTED: { icon: 'close-circle-outline', title: 'Account not approved', text: 'Your registration was not approved.', color: C.bad },
  ACCESS_DISABLED: { icon: 'lock-closed-outline', title: 'Account disabled', text: 'Your account has been disabled. Please contact your administrator.', color: C.bad },
  ACCESS_REVOKED: { icon: 'lock-closed-outline', title: 'Access revoked', text: 'Your access has been revoked. Please contact your administrator.', color: C.bad },
  WRONG_APP: { icon: 'swap-horizontal-outline', title: 'Wrong app', text: 'This account is not a van salesman account. Use the web site for admin accounts.', color: C.warn },
};

export default function Status() {
  const blocked = useAuth((s) => s.blocked) as Blocked | null; const msg = useAuth((s) => s.blockedMessage); const signedIn = useAuth((s) => s.signedIn);
  const c = COPY[blocked ?? 'APPROVAL_PENDING'] ?? COPY.ACCESS_DISABLED;
  return (
    <AuthShell title={c.title}>
      <Card style={{ alignItems: 'center', padding: 24 }}>
        <Ionicons name={c.icon} size={56} color={c.color} />
        <Text style={{ marginTop: 12, fontSize: 16, textAlign: 'center', color: C.text, lineHeight: 22 }}>{c.text}</Text>
        {msg && msg !== c.text ? <Text style={{ marginTop: 10, color: C.muted, textAlign: 'center' }}>{msg}</Text> : null}
      </Card>
      <Button title={signedIn ? 'Log out' : 'Back to login'} onPress={async () => { if (signedIn) await useAuth.getState().logout(); useAuth.getState().setBlocked(null); }} />
    </AuthShell>
  );
}
