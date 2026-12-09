import { asMinor, multiplyByQty, type Minor, type Qty } from '@surtivox/pos-core';
import { allowsFractionOn, assertQtyAllowed } from './quantityGuard.ts';
import type { SaleOpsDatabase, SaleOpsIds } from './saleOps.ts';

export interface PurchaseLine { productId: string; name: string; quantity: Qty; unitCost: Minor }
export interface PurchaseReceipt { referenceNo: string; total: Minor; itemCount: number }

export async function createPurchaseOn(
  db: SaleOpsDatabase,
  ids: SaleOpsIds,
  storeId: string,
  supplierId: string | null,
  lines: PurchaseLine[],
  note?: string,
  now: number = Date.now(),
): Promise<PurchaseReceipt> {
  const valid = lines.filter((l) => l.quantity > 0);
  if (valid.length === 0) throw new Error('Agrega al menos un artículo a la compra');
  for (const l of valid) assertQtyAllowed(l.quantity, await allowsFractionOn(db, l.productId), l.name);
  const lineTotals = valid.map((l) => multiplyByQty(l.unitCost, l.quantity));
  const total = lineTotals.reduce((n, v) => n + v, 0);
  const purchaseId = ids.newId();
  const countRow = await db.getFirstAsync<{ c: number }>('SELECT COUNT(*) AS c FROM purchases');
  const referenceNo = `PO-${String((countRow?.c ?? 0) + 1).padStart(4, '0')}`;

  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO purchases (id,store_id,supplier_id,reference_no,total,note,status,purchased_at,created_at,updated_at,device_id,version)
       VALUES (?,?,?,?,?,?, 'received', ?,?,?,?,1)`,
      [purchaseId, storeId, supplierId, referenceNo, total, note?.trim() || null, now, now, now, ids.deviceId],
    );
    for (const [i, l] of valid.entries()) {
      await db.runAsync(
        `INSERT INTO purchase_items (id,purchase_id,product_id,product_name_snapshot,unit_cost,quantity,line_total,created_at,device_id)
         VALUES (?,?,?,?,?,?,?,?,?)`,
        [ids.newId(), purchaseId, l.productId, l.name, l.unitCost, l.quantity, lineTotals[i]!, now, ids.deviceId],
      );
      await db.runAsync(
        `INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,reference_type,reference_id,created_at,device_id)
         VALUES (?,?,?,'purchase',?, 'purchase', ?, ?, ?)`,
        [ids.newId(), storeId, l.productId, l.quantity, purchaseId, now, ids.deviceId],
      );
      await db.runAsync(
        `UPDATE products SET cost_price=?, updated_at=?, version=version+1 WHERE id=?`,
        [l.unitCost, now, l.productId],
      );
    }
  });

  return { referenceNo, total: asMinor(total), itemCount: valid.length };
}
