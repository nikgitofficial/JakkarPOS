import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { formatYmd, isYmd, presetRange, type RangePreset } from '../lib/dates';
import { C } from '../theme';
import { Button, Chip, Field } from './ui';

export interface Range { from: string; to: string }
const PRESETS: { k: Exclude<RangePreset, 'CUSTOM'>; label: string }[] = [
  { k: 'TODAY', label: 'Today' }, { k: 'YESTERDAY', label: 'Yesterday' }, { k: 'LAST7', label: '7 days' }, { k: 'MONTH', label: 'This month' },
];

/** Today / Yesterday / 7 days / This month / Custom (YYYY-MM-DD from–to). */
export function RangePicker({ preset, range, onChange }: { preset: RangePreset; range: Range; onChange: (p: RangePreset, r: Range) => void }) {
  const [from, setFrom] = useState(range.from); const [to, setTo] = useState(range.to); const [err, setErr] = useState<string | null>(null);
  const apply = () => {
    if (!isYmd(from) || !isYmd(to)) return setErr('Use the format YYYY-MM-DD, e.g. 2026-12-31.');
    if (from > to) return setErr('"From" must be on or before "To".');
    if ((Date.parse(to) - Date.parse(from)) / 86_400_000 > 366) return setErr('Maximum range is 1 year.');
    setErr(null); onChange('CUSTOM', { from, to });
  };
  return (
    <View>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap' }}>
        {PRESETS.map((p) => <Chip key={p.k} label={p.label} active={preset === p.k} onPress={() => { const r = presetRange(p.k); setFrom(r.from); setTo(r.to); setErr(null); onChange(p.k, r); }} />)}
        <Chip label="Custom" active={preset === 'CUSTOM'} onPress={() => onChange('CUSTOM', { from, to })} />
      </View>
      {preset === 'CUSTOM' ? (
        <View>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <View style={{ flex: 1 }}><Field label="From" value={from} onChangeText={setFrom} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" /></View>
            <View style={{ flex: 1 }}><Field label="To" value={to} onChangeText={setTo} placeholder="YYYY-MM-DD" autoCapitalize="none" keyboardType="numbers-and-punctuation" /></View>
          </View>
          {err ? <Text style={{ color: C.bad, marginBottom: 8 }}>{err}</Text> : null}
          <Button title="Show" small kind="secondary" onPress={apply} />
        </View>
      ) : <Text style={{ color: C.muted, marginTop: 2 }}>{range.from === range.to ? formatYmd(range.from) : `${formatYmd(range.from)} – ${formatYmd(range.to)}`}</Text>}
    </View>
  );
}
