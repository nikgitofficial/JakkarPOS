import { PermissionsAndroid, Platform } from 'react-native';
import RNBluetoothClassic, { type BluetoothDevice } from 'react-native-bluetooth-classic';
import { Buffer } from 'buffer';
import type { InvoiceData } from './invoice';
import { buildInvoiceEscPos, buildTestPage } from './invoice-escpos';
import { usePrinter } from '../store/printer';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

const MODULE_MISSING =
  'Bluetooth printing is not available in this build. Install the latest development / production build (not Expo Go).';

export async function ensureBluetoothReady() {
  if (Platform.OS !== 'android') throw new Error('Bluetooth printing is only supported on Android.');
  const api = Number(Platform.Version);
  const wanted = api >= 31
    ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT, PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN]
    : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];
  const res = await PermissionsAndroid.requestMultiple(wanted);
  if (Object.values(res).some((v) => v !== PermissionsAndroid.RESULTS.GRANTED))
    throw new Error('Bluetooth permission was denied. Allow it in your phone settings.');

  let enabled = false;
  try {
    enabled = await RNBluetoothClassic.isBluetoothEnabled();
  } catch (e) {
    // The native module is null when the app was built without the library (or runs in Expo Go).
    console.warn('Bluetooth module error:', e);
    throw new Error(MODULE_MISSING);
  }
  if (!enabled) {
    try { await RNBluetoothClassic.requestBluetoothEnabled(); }
    catch { throw new Error('Please turn on Bluetooth.'); }
  }
}

/** Printers already paired in Android Settings. */
export async function listPairedPrinters(): Promise<BluetoothDevice[]> {
  await ensureBluetoothReady();
  return RNBluetoothClassic.getBondedDevices();
}

async function send(address: string, bytes: Uint8Array) {
  const dev = await RNBluetoothClassic.connectToDevice(address); // returns the open connection if already connected
  const buf = Buffer.from(bytes);
  // small chunks: cheap 58mm printers have tiny buffers and drop data if flooded
  for (let i = 0; i < buf.length; i += 256) {
    // `as any`: the library's Buffer type comes from @types/node, ours from the "buffer" package.
    await dev.write(Buffer.from(buf.subarray(i, i + 256)) as any);
    await sleep(40);
  }
}

async function printBytes(bytes: Uint8Array) {
  const address = usePrinter.getState().address;
  if (!address) throw new Error('No printer selected. Set one up in More › Receipt printer.');
  await ensureBluetoothReady();
  try {
    await send(address, bytes);
  } catch {
    // stale connection (printer was off / slept) → reconnect once
    try { await RNBluetoothClassic.disconnectFromDevice(address); } catch {}
    await sleep(500);
    await send(address, bytes);
  }
}

export const printTestPage = () => printBytes(buildTestPage());
export const printInvoice = (d: InvoiceData) => printBytes(buildInvoiceEscPos(d));
