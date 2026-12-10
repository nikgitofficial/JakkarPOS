import { StreamableFile } from '@nestjs/common';
import type { Response } from 'express';

const NUMERIC = /^-?\d+(\.\d+)?$/;
export const cell = (v: unknown) => {
  if (v === null || v === undefined) return '';
  let s = v instanceof Date ? v.toISOString() : String(v);
  // neutralise spreadsheet formula injection (=, +, -, @, tab, CR) but keep genuine negative numbers numeric
  if (/^[=+\-@\t\r]/.test(s) && !NUMERIC.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

/** Builds a UTF-8 CSV download (with BOM so Excel reads ₱ / ñ correctly). */
export function csvFile(res: Response, filename: string, headers: string[], rows: unknown[][]): StreamableFile {
  const body = [headers, ...rows].map((r) => r.map(cell).join(',')).join('\r\n');
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="${filename.replace(/[^\w.\-]/g, '_')}"`);
  return new StreamableFile(Buffer.from(`﻿${body}`, 'utf8'));
}

export const pesos = (cents: number | string | null | undefined) => (Number(cents ?? 0) / 100).toFixed(2);
