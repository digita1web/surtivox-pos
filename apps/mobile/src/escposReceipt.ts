import ReceiptPrinterEncoder from '@point-of-sale/receipt-printer-encoder';
import { formatQty, type Minor, type Qty } from '@surtivox/pos-core';

export type EscPosPaper = 'thermal58' | 'thermal80';

export interface EscPosLine {
  name: string;
  quantity: Qty;
  unit?: string | null;
  unitPrice: Minor;
  lineTotal: Minor;
}

export interface EscPosReceipt {
  shopName: string;
  taxId?: string;
  contact?: string[];
  invoiceNo: string;
  soldAt: number;
  staffName?: string | null;
  customerName?: string | null;
  paymentLabel: string;
  lines: EscPosLine[];
  subtotal: Minor;
  discountTotal?: Minor;
  taxTotal: Minor;
  grandTotal: Minor;
  received?: Minor;
  change?: Minor;
  footer?: string;
  terms?: string;
}

export interface EscPosOptions {
  paper: EscPosPaper;
  money: (value: Minor) => string;
  formatDate: (ms: number) => string;
  cut?: 'partial' | 'full' | false;
  openDrawer?: boolean;
}

export interface ReceiptRow {
  text: string;
  align: 'left' | 'center' | 'right';
  bold?: boolean;
}

export const paperColumns = (paper: EscPosPaper): number => (paper === 'thermal58' ? 32 : 48);

const clean = (s: string): string =>
  s.replace(/[\u00A0\u2007\u2009\u202F]/g, ' ').replace(/[\u0000-\u001F\u007F]/g, ' ').replace(/ {2,}/g, ' ').trim();

const lines = (s: string): string[] => s.split(/\r?\n/).map(clean).filter((l) => l.length > 0);

function wrap(text: string, columns: number): string[] {
  const out: string[] = [];
  let current = '';
  for (const word of clean(text).split(' ').filter(Boolean)) {
    let w = word;
    while (w.length > columns) {
      if (current) { out.push(current); current = ''; }
      out.push(w.slice(0, columns));
      w = w.slice(columns);
    }
    if (!current) current = w;
    else if (current.length + 1 + w.length <= columns) current += ` ${w}`;
    else { out.push(current); current = w; }
  }
  if (current) out.push(current);
  return out;
}

function twoColumns(left: string, right: string, columns: number, bold = false): ReceiptRow[] {
  const l = clean(left);
  const r = clean(right);
  if (l.length + 1 + r.length <= columns) {
    return [{ text: l + ' '.repeat(columns - l.length - r.length) + r, align: 'left', bold }];
  }
  return [
    ...wrap(l, columns).map((text): ReceiptRow => ({ text, align: 'left', bold })),
    ...wrap(r, columns).map((text): ReceiptRow => ({ text, align: 'right', bold })),
  ];
}

export function layoutReceipt(r: EscPosReceipt, o: EscPosOptions): ReceiptRow[] {
  const cols = paperColumns(o.paper);
  const rows: ReceiptRow[] = [];
  const add = (text: string, align: ReceiptRow['align'] = 'left', bold = false) => {
    for (const piece of wrap(text, cols)) rows.push({ text: piece, align, bold });
  };
  const rule = () => rows.push({ text: '-'.repeat(cols), align: 'left' });

  add(r.shopName, 'center', true);
  if (r.taxId && clean(r.taxId)) add(`NIT: ${clean(r.taxId)}`, 'center');
  for (const c of r.contact ?? []) add(c, 'center');
  rule();
  add(`Factura: ${r.invoiceNo}`);
  add(`Fecha: ${o.formatDate(r.soldAt)}`);
  if (r.staffName) add(`Atendido por: ${r.staffName}`);
  if (r.customerName) add(`Cliente: ${r.customerName}`);
  add(`Pago: ${r.paymentLabel}`);
  rule();
  for (const l of r.lines) {
    add(l.name);
    const unit = l.unit && l.unit !== 'und' ? ` ${clean(l.unit)}` : '';
    rows.push(...twoColumns(`${formatQty(l.quantity)}${unit} x ${o.money(l.unitPrice)}`, o.money(l.lineTotal), cols));
  }
  rule();
  rows.push(...twoColumns('Subtotal', o.money(r.subtotal), cols));
  if (r.discountTotal && r.discountTotal > 0) rows.push(...twoColumns('Descuento', `- ${o.money(r.discountTotal)}`, cols));
  if (r.taxTotal > 0) rows.push(...twoColumns('Impuesto', o.money(r.taxTotal), cols));
  rows.push(...twoColumns('TOTAL', o.money(r.grandTotal), cols, true));
  if (r.received != null) {
    rows.push(...twoColumns(`Pagado · ${r.paymentLabel}`, o.money(r.received), cols));
    if (r.change != null) rows.push(...twoColumns('Cambio', o.money(r.change), cols));
  } else {
    rows.push(...twoColumns(`A cuenta · ${r.paymentLabel}`, o.money(r.grandTotal), cols));
  }
  const footer = r.footer ? lines(r.footer) : [];
  const terms = r.terms ? lines(r.terms) : [];
  if (footer.length > 0 || terms.length > 0) rule();
  for (const f of footer) add(f, 'center');
  for (const t of terms) add(t);
  return rows;
}

export function buildEscPosReceipt(r: EscPosReceipt, o: EscPosOptions): Uint8Array {
  const encoder = new ReceiptPrinterEncoder({ language: 'esc-pos', columns: paperColumns(o.paper), codepageMapping: 'epson' });
  encoder.initialize().codepage('auto');
  for (const row of layoutReceipt(r, o)) encoder.align(row.align).bold(row.bold === true).line(row.text);
  encoder.align('left').bold(false).newline().newline();
  if (o.openDrawer) encoder.pulse(0);
  const cut = o.cut === undefined ? 'partial' : o.cut;
  if (cut) encoder.cut(cut);
  return encoder.encode();
}
