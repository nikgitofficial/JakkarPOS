import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { ApiError } from '../../src/api/client';
import * as E from '../../src/api/endpoints';
import { AuthShell } from '../../src/components/AuthShell';
import { Banner, Button, Card, Chip, Field } from '../../src/components/ui';
import { C } from '../../src/theme';

export default function Register() {
  const router = useRouter();
  const [f, setF] = useState({ name: '', email: '', password: '', phone: '', code: '' });
  const [plan, setPlan] = useState<'MONTHLY' | 'YEARLY'>('MONTHLY');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null); const [done, setDone] = useState<string | null>(null);
  const set = (k: keyof typeof f) => (v: string) => setF((p) => ({ ...p, [k]: v }));

  const submit = async () => {
    if (f.name.trim().length < 2) return setErr('Enter your full name.');
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) return setErr('Enter a valid email.');
    if (f.password.length < 8) return setErr('Password must be at least 8 characters.');
    setBusy(true); setErr(null);
    try {
      const r = await E.register({ name: f.name.trim(), email: f.email, password: f.password, phone: f.phone.trim() || undefined, subAdminCode: f.code.trim() ? f.code.trim().toUpperCase() : undefined, requestedPlan: plan });
      setDone(r.message);
    } catch (e) {
      const a = e as ApiError;
      setErr(a.code === 'EMAIL_TAKEN' ? 'That email is already registered.' : a.code === 'BAD_CODE' ? 'That sub-admin code is not valid. Ask your sub-admin for the correct code.' : a.message);
    } finally { setBusy(false); }
  };

  if (done) return (
    <AuthShell title="Waiting for approval" subtitle="Salamat! Natanggap na namin ang iyong registration.">
      <Card><Text style={{ fontSize: 16, color: C.text, lineHeight: 22 }}>{done}</Text>
        <Text style={{ color: C.muted, marginTop: 10, lineHeight: 20 }}>An administrator will confirm your payment and approve your account. Once approved, log in with your email and password. Your sub-admin then loads stock into your van.</Text></Card>
      <Button title="Back to login" onPress={() => router.replace('/(auth)/login')} />
    </AuthShell>
  );
  return (
    <AuthShell title="Create account" subtitle="For van salesmen. An administrator must approve your account.">
      {err ? <Banner text={err} tone="bad" /> : null}
      <Field label="Full name" value={f.name} onChangeText={set('name')} placeholder="Juan Dela Cruz" />
      <Field label="Email" value={f.email} onChangeText={set('email')} autoCapitalize="none" keyboardType="email-address" />
      <Field label="Password" value={f.password} onChangeText={set('password')} secureTextEntry autoCapitalize="none" hint="At least 8 characters" />
      <Field label="Mobile number" value={f.phone} onChangeText={set('phone')} keyboardType="phone-pad" placeholder="09xx xxx xxxx" />
      <Field label="Sub-admin code (optional)" value={f.code} onChangeText={set('code')} autoCapitalize="characters" maxLength={12} hint="6-character code from your distributor, so you are linked to them." />
      <Text style={{ fontSize: 13, fontWeight: '700', color: C.muted, marginBottom: 6 }}>Plan</Text>
      <View style={{ flexDirection: 'row' }}>
        <Chip label="Monthly" active={plan === 'MONTHLY'} onPress={() => setPlan('MONTHLY')} />
        <Chip label="Yearly" active={plan === 'YEARLY'} onPress={() => setPlan('YEARLY')} />
      </View>
      <Text style={{ color: C.muted, fontSize: 12, marginBottom: 14 }}>Prices and payment instructions are shown after approval.</Text>
      <Button title="Submit for approval" onPress={submit} loading={busy} />
      <Button title="I already have an account" kind="ghost" onPress={() => router.replace('/(auth)/login')} style={{ marginTop: 8 }} />
    </AuthShell>
  );
}
