import { asQty, formatQty, parseQty, type Qty } from '@surtivox/pos-core';

export const csvQtyText = (milli: number): string => formatQty(asQty(milli), '.');

export const qtyFromCsv = (text: string): Qty => parseQty(text) ?? asQty(0);
