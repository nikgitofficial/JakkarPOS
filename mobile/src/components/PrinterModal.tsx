import React, { useEffect, useState } from 'react';
import { Alert, Modal, Pressable, ScrollView, Switch, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { BluetoothDevice } from 'react-native-bluetooth-classic';
import { listPairedPrinters, printTestPage } from '../lib/printer';
import { usePrinter } from '../store/printer';
import { C } from '../theme';
import { Banner, Button } from './ui';

export function PrinterModal({ onClose }: { onClose: () => void }) {
  const { address, autoPrint, select, forget, setAutoPrint } = usePrinter();
  const [devices, setDevices] = useState<BluetoothDevice[]>([]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  async function load() {
    setErr('');
    try { setDevices(await listPairedPrinters()); }
    catch (e) { setErr(e instanceof Error ? e.message : 'Could not read paired devices'); }
  }
  useEffect(() => { load(); }, []);

  async function test() {
    setBusy(true);
    try { await printTestPage(); }
    catch (e) { Alert.alert('Print failed', e instanceof Error ? e.message : 'Check that the printer is on and in range.'); }
    finally { setBusy(false); }
  }

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={{ flex: 1, backgroundColor: C.bg }}>
        <ScrollView contentContainerStyle={{ padding: 16, gap: 10 }}>
          <Text style={{ fontSize: 22, fontWeight: '800', color: C.text }}>Receipt printer</Text>
          <Text style={{ color: C.muted, lineHeight: 20 }}>
            1) Turn the printer on. 2) Pair it in Android Settings › Bluetooth (PIN 0000 or 1234). 3) Pick it below.
          </Text>

          {err ? <Banner tone="bad" text={err} /> : null}
          {devices.length === 0 && !err ? <Text style={{ color: C.muted }}>No paired devices found.</Text> : null}

          {devices.map((d) => {
            const active = d.address === address;
            return (
              <Pressable key={d.address} onPress={() => select(d.address, d.name)}
                style={{ padding: 14, borderRadius: 12, borderWidth: active ? 2 : 1, borderColor: active ? C.primary : C.border, backgroundColor: '#fff' }}>
                <Text style={{ fontWeight: '700', color: C.text }}>{d.name} {active ? '✔' : ''}</Text>
                <Text style={{ color: C.muted, fontSize: 12 }}>{d.address}</Text>
              </Pressable>
            );
          })}
          <Button title="Refresh list" kind="ghost" icon="refresh" onPress={load} />

          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginVertical: 8 }}>
            <Text style={{ fontWeight: '700', color: C.text, flex: 1, paddingRight: 8 }}>Print automatically after each sale</Text>
            <Switch value={autoPrint} onValueChange={setAutoPrint} trackColor={{ true: C.primary }} />
          </View>

          <Button title="Print test page" icon="print-outline" onPress={test} loading={busy} disabled={!address} />
          {address ? <Button title="Forget this printer" kind="danger" onPress={forget} /> : null}
          <Button title="Close" kind="ghost" onPress={onClose} />
        </ScrollView>
      </SafeAreaView>
    </Modal>
  );
}
