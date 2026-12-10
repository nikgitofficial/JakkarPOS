import React, { useState } from 'react';
import { Alert } from 'react-native';
import { ApiError } from '../src/api/client';
import * as E from '../src/api/endpoints';
import { Banner, Button, Field, Screen } from '../src/components/ui';
import { useAuth } from '../src/store/auth';

export default function ChangePassword() {
  const [cur, setCur] = useState(''); const [n1, setN1] = useState(''); const [n2, setN2] = useState('');
  const [err, setErr] = useState<string | null>(null); const [busy, setBusy] = useState(false);
  const submit = async () => {
    if (n1.length < 8) return setErr('New password must be at least 8 characters.');
    if (n1 !== n2) return setErr('The new passwords do not match.');
    setBusy(true); setErr(null);
    try {
      await E.changePassword(cur, n1);
      // the server revokes every refresh token on password change, so log in again
      Alert.alert('Password changed', 'Please log in with your new password.', [{ text: 'OK', onPress: () => useAuth.getState().logout() }], { cancelable: false });
    } catch (e) { const a = e as ApiError; setErr(a.code === 'WRONG_PASSWORD' ? 'Your current password is wrong.' : a.network ? 'You need an internet connection.' : a.message); } finally { setBusy(false); }
  };
  return (
    <Screen>
      {err ? <Banner tone="bad" text={err} /> : null}
      <Field label="Current password" value={cur} onChangeText={setCur} secureTextEntry autoCapitalize="none" />
      <Field label="New password" value={n1} onChangeText={setN1} secureTextEntry autoCapitalize="none" hint="At least 8 characters" />
      <Field label="Repeat new password" value={n2} onChangeText={setN2} secureTextEntry autoCapitalize="none" />
      <Button title="Change password" onPress={submit} loading={busy} />
    </Screen>
  );
}
