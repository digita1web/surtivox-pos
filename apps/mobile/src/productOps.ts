import type { Minor, Qty } from '@surtivox/pos-core';
import { assertQtyAllowed, unitAllowsFraction } from './quantityGuard.ts';
import type { SaleOpsDatabase, SaleOpsIds } from './saleOps.ts';

export interface NewProductInput {
  storeId: string;
  name: string;
  barcode?: string | null;
  imageUri?: string | null;
  sellingPrice: Minor;
  costPrice: Minor;
  taxBps: number;
  openingStock: Qty;
  sku?: string | null;
  unit?: string | null;
  categoryId?: string | null;
  lowStockThreshold?: Qty | null;
}

export interface ProductFieldsInput {
  id: string;
  name: string;
  sellingPrice: Minor;
  costPrice: Minor;
  taxBps: number;
  barcode?: string | null;
  sku?: string | null;
  unit?: string | null;
  categoryId?: string | null;
  lowStockThreshold?: Qty | null;
  imageUri?: string | null;
}

export async function createProductOn(db: SaleOpsDatabase, ids: SaleOpsIds, input: NewProductInput, now: number = Date.now()): Promise<string> {
  const unit = input.unit?.trim() || 'unit';
  const allow = await unitAllowsFraction(db, unit);
  assertQtyAllowed(input.openingStock, allow, input.name);
  if (input.lowStockThreshold != null) assertQtyAllowed(input.lowStockThreshold, allow, input.name);
  const id = ids.newId();
  await db.withTransactionAsync(async () => {
    await db.runAsync(
      `INSERT INTO products (id,store_id,category_id,name,sku,barcode,image_uri,cost_price,selling_price,unit,track_inventory,low_stock_threshold,tax_bps,active,created_at,updated_at,device_id,version)
       VALUES (?,?,?,?,?,?,?,?,?,?,1,?,?,1,?,?,?,1)`,
      [id, input.storeId, input.categoryId ?? null, input.name, input.sku?.trim() || null, input.barcode?.trim() || null, input.imageUri || null,
        input.costPrice, input.sellingPrice, unit, input.lowStockThreshold ?? null, input.taxBps, now, now, ids.deviceId],
    );
    if (input.openingStock > 0) {
      await db.runAsync(
        `INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,reference_type,note,created_at,device_id)
         VALUES (?,?,?,'opening_stock',?, 'opening', 'initial stock', ?, ?)`,
        [ids.newId(), input.storeId, id, input.openingStock, now, ids.deviceId],
      );
    }
  });
  return id;
}

export async function updateProductFieldsOn(db: Pick<SaleOpsDatabase, 'getFirstAsync' | 'runAsync'>, input: ProductFieldsInput, now: number = Date.now()): Promise<void> {
  if (input.lowStockThreshold != null) {
    const unit = input.unit !== undefined
      ? input.unit?.trim() || 'unit'
      : (await db.getFirstAsync<{ unit: string | null }>('SELECT unit FROM products WHERE id=?', [input.id]))?.unit || 'unit';
    assertQtyAllowed(input.lowStockThreshold, await unitAllowsFraction(db, unit), input.name.trim());
  }
  const sets = ['name=?', 'selling_price=?', 'cost_price=?', 'tax_bps=?', 'barcode=?'];
  const args: (string | number | null)[] = [input.name.trim(), input.sellingPrice, input.costPrice, input.taxBps, input.barcode?.trim() || null];
  const opt = (col: string, key: keyof ProductFieldsInput, val: string | number | null) => {
    if (input[key] !== undefined) { sets.push(`${col}=?`); args.push(val); }
  };
  opt('sku', 'sku', input.sku?.trim() || null);
  opt('unit', 'unit', input.unit?.trim() || 'unit');
  opt('category_id', 'categoryId', input.categoryId ?? null);
  opt('low_stock_threshold', 'lowStockThreshold', input.lowStockThreshold ?? null);
  opt('image_uri', 'imageUri', input.imageUri ?? null);
  await db.runAsync(
    `UPDATE products SET ${sets.join(', ')}, updated_at=?, version=version+1 WHERE id=?`,
    [...args, now, input.id],
  );
}
