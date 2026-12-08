import { asMinor, asQty, type Minor, type Qty } from '@surtivox/types';

export { asQty, type Qty };

export const QTY_SCALE = 1000;

const WHOLE_AND_FRACTION = /^(\d+)(?:[.,](\d{1,3}))?$/;
const FRACTION_ONLY = /^[.,](\d{1,3})$/;

export function qtyFromUnits(units: number): Qty {
  const q = units * QTY_SCALE;
  if (!Number.isInteger(units) || units < 0 || !Number.isSafeInteger(q)) {
    throw new RangeError(`units must be a non-negative safe integer, got ${units}`);
  }
  return asQty(q);
}

export function parseQty(text: string): Qty | null {
  const s = text.trim();
  const whole = WHOLE_AND_FRACTION.exec(s);
  const fraction = whole ? null : FRACTION_ONLY.exec(s);
  if (!whole && !fraction) return null;
  const intPart = whole ? whole[1]! : '0';
  const decimals = (whole ? whole[2] : fraction![1]) ?? '';
  const q = Number(intPart) * QTY_SCALE + Number(decimals.padEnd(3, '0'));
  return Number.isSafeInteger(q) ? asQty(q) : null;
}

export function formatQty(q: Qty, decimalSeparator: string = ','): string {
  const sign = q < 0 ? '-' : '';
  const abs = Math.abs(q);
  const whole = Math.floor(abs / QTY_SCALE);
  const fraction = String(abs % QTY_SCALE).padStart(3, '0').replace(/0+$/, '');
  return `${sign}${whole}${fraction ? decimalSeparator + fraction : ''}`;
}

export const isWholeQty = (q: Qty): boolean => q % QTY_SCALE === 0;

/** amount × qty / 1000, rounded half away from zero. BigInt keeps the product exact past 2^53. */
export function multiplyByQty(amount: Minor, qty: Qty): Minor {
  if (!Number.isSafeInteger(amount)) throw new RangeError(`amount must be a safe integer, got ${amount}`);
  if (!Number.isSafeInteger(qty) || qty < 0) throw new RangeError(`qty must be a non-negative integer, got ${qty}`);
  const product = BigInt(amount) * BigInt(qty);
  const scale = BigInt(QTY_SCALE);
  const half = scale / 2n;
  const rounded = product >= 0n ? (product + half) / scale : -((-product + half) / scale);
  const result = Number(rounded);
  if (!Number.isSafeInteger(result)) throw new RangeError('line gross must be a safe integer');
  return asMinor(result);
}
