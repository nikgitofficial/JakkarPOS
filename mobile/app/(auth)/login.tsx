import { Link } from 'expo-router';
import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { AuthShell } from '../../src/components/AuthShell';
import { Banner, Button, Field } from '../../src/components/ui';
import { ApiError } from '../../src/api/client';
import { useAuth } from '../../src/store/auth';
import { C } from '../../src/theme';

export default function Login() {
  const [email, setEmail] = useState(''); const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false); const [err, setErr] = useState<string | null>(null);
  const note = useAuth((s) => s.sessionNote);
  const submit = async () => {
    if (!email.trim() || !password) return setErr('Enter your email and password.');
    setBusy(true); setErr(null);
    try { await useAuth.getState().login(email, password); }
    catch (e) {
      const a = e as ApiError;
      if (a.network) setErr('No internet connection. You need to be online to log in the first time.');
      else if (a.code === 'BAD_CREDENTIALS') setErr('Wrong email or password.');
      else if (!useAuth.getState().blocked) setErr(a.message);
    } finally { setBusy(false); }
  };
  return (
    <AuthShell title="Maligayang pagdating!" subtitle="Log in with your van salesman account.">
      {note ? <Banner text={note} tone="info" /> : null}
      {err ? <Banner text={err} tone="bad" /> : null}
      <Field label="Email" value={email} onChangeText={setEmail} autoCapitalize="none" keyboardType="email-address" autoComplete="email" placeholder="juan@example.com" />
      <Field label="Password" value={password} onChangeText={setPassword} secureTextEntry autoCapitalize="none" placeholder="••••••••" onSubmitEditing={submit} />
      <Button title="Log in" onPress={submit} loading={busy} />
      <View style={{ marginTop: 20, alignItems: 'center' }}>
        <Text style={{ color: C.muted }}>New salesman?</Text>
        <Link href="/(auth)/register" style={{ color: C.primary, fontWeight: '800', fontSize: 16, padding: 8 }}>Create an account</Link>
      </View>
    </AuthShell>
  );
}
