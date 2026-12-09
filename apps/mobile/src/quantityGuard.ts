import { isWholeQty, type Qty } from '@surtivox/pos-core';
import type { SaleOpsDatabase } from './saleOps.ts';

export function assertQtyAllowed(qty: Qty, allowFraction: boolean, name: string): void {
  if (!Number.isSafeInteger(qty) || qty < 0) throw new Error(`La cantidad de ${name} no es válida`);
  if (!allowFraction && !isWholeQty(qty)) throw new Error(`${name} solo admite unidades enteras`);
}

export async function allowsFractionOn(db: Pick<SaleOpsDatabase, 'getFirstAsync'>, productId: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ allow: number | null }>(
    'SELECT u.allow_fraction AS allow FROM products p LEFT JOIN units u ON u.id = p.unit WHERE p.id=?',
    [productId],
  );
  return row?.allow === 1;
}

export async function unitAllowsFraction(db: Pick<SaleOpsDatabase, 'getFirstAsync'>, unit: string): Promise<boolean> {
  const row = await db.getFirstAsync<{ allow: number }>('SELECT allow_fraction AS allow FROM units WHERE id=?', [unit]);
  return row?.allow === 1;
}
