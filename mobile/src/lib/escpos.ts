const ESC = 0x1b, GS = 0x1d;
/** 58mm paper, Font A = 32 characters per line. */
export const WIDTH = 32;

/** Printers use a single-byte codepage: strip accents and anything non-ASCII (₱ → use "PHP"). */
export const clean = (s: string) =>
  s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\x20-\x7E]/g, '?');

export function wrap(s: string, w = WIDTH): string[] {
  const out: string[] = [];
  let cur = '';
  for (const word of clean(s).split(/\s+/).filter(Boolean)) {
    if (word.length > w) { // very long word: hard split
      if (cur) { out.push(cur); cur = ''; }
      for (let i = 0; i < word.length; i += w) out.push(word.slice(i, i + w));
    } else if ((cur ? cur.length + 1 : 0) + word.length > w) {
      out.push(cur); cur = word;
    } else cur = cur ? `${cur} ${word}` : word;
  }
  if (cur) out.push(cur);
  return out.length ? out : [''];
}

export class EscPos {
  private b: number[] = [];
  raw(...n: number[]) { this.b.push(...n); return this; }
  init() { return this.raw(ESC, 0x40, ESC, 0x74, 0); } // reset + PC437
  align(a: 'left' | 'center' | 'right') { return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[a]); }
  bold(on: boolean) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  /** Double width + height. Only 16 characters fit per line while on. */
  big(on: boolean) { return this.raw(GS, 0x21, on ? 0x11 : 0x00); }
  text(s: string) { for (const ch of clean(s)) this.b.push(ch.charCodeAt(0)); return this; }
  line(s = '') { return this.text(s).raw(0x0a); }
  wrapped(s: string, w = WIDTH) { wrap(s, w).forEach((l) => this.line(l)); return this; }
  /** left text ........ right text */
  row(l: string, r: string, w = WIDTH) {
    const right = clean(r);
    const left = clean(l).slice(0, Math.max(0, w - right.length - 1));
    return this.line(left + ' '.repeat(Math.max(1, w - left.length - right.length)) + right);
  }
  rule(ch = '-') { return this.line(ch.repeat(WIDTH)); }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }
  bytes() { return Uint8Array.from(this.b); }
}
