'use client';
import { useEffect, useState } from 'react';

const toText = (c: number | null) => (c === null ? '' : (c / 100).toFixed(2));
const toCents = (s: string): number | null => {
  const t = s.replace(/[,₱\s]/g, '');
  if (t === '' || isNaN(Number(t))) return null;
  return Math.round(Number(t) * 100);
};

/** Pesos in the box, integer centavos out. `null` = blank. */
export function MoneyInput({ value, onChange, placeholder, disabled, className, required }: { value: number | null; onChange: (cents: number | null) => void; placeholder?: string; disabled?: boolean; className?: string; required?: boolean }) {
  const [text, setText] = useState(toText(value));
  useEffect(() => { if (toCents(text) !== value) setText(toText(value)); /* eslint-disable-next-line */ }, [value]);
  return (
    <div className="relative">
      <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-sm text-ink-400">₱</span>
      <input
        className={`input !pl-7 text-right tabular-nums ${className ?? ''}`} inputMode="decimal" disabled={disabled} required={required}
        placeholder={placeholder ?? '0.00'} value={text}
        onChange={(e) => { const v = e.target.value; if (/^[0-9,]*\.?[0-9]{0,2}$/.test(v)) { setText(v); onChange(toCents(v)); } }}
        onBlur={() => { const c = toCents(text); setText(toText(c)); }}
      />
    </div>
  );
}
