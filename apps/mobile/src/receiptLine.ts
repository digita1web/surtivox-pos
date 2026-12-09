import type { Minor, Qty } from '@surtivox/pos-core';
import { showQty } from './qtyText.ts';

export interface ReceiptLineData {
  quantity: Qty;
  unitPrice: Minor;
  lineTotal: Minor;
}

export function receiptLineParts(line: ReceiptLineData, money: (value: Minor) => string): { qty: string; unit: string } {
  return { qty: showQty(line.quantity), unit: money(line.unitPrice) };
}
