import { asQty, qtyFromUnits, suggestReorder, type Qty, type SalesPoint } from '@surtivox/pos-core';
import { tracksInventory, type InventoryTracked } from './pos/stockPolicy.ts';
import type { SaleOpsDatabase } from './saleOps.ts';

type ReadDb = Pick<SaleOpsDatabase, 'getAllAsync' | 'getFirstAsync'>;

export const DEFAULT_LOW_STOCK: Qty = qtyFromUnits(5);

export const isLowStock = (p: InventoryTracked & { stock: number; low_stock_threshold?: number | null }): boolean =>
  tracksInventory(p) && p.stock > 0 && p.stock <= (p.low_stock_threshold ?? DEFAULT_LOW_STOCK);

export interface TodayStats { totalSales: number; orders: number; itemsSold: Qty }

export async function todayStatsOn(db: ReadDb, storeId: string, since: number): Promise<TodayStats> {
  const sale = await db.getFirstAsync<{ total: number; orders: number }>(
    `SELECT COALESCE(SUM(grand_total),0) AS total, COUNT(*) AS orders
     FROM sales WHERE store_id=? AND status='completed' AND sold_at >= ?`, [storeId, since],
  );
  const items = await db.getFirstAsync<{ n: number }>(
    `SELECT COALESCE(SUM(si.quantity),0) AS n FROM sale_items si
     JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id=? AND s.status='completed' AND s.sold_at >= ?`, [storeId, since],
  );
  return { totalSales: sale?.total ?? 0, orders: sale?.orders ?? 0, itemsSold: asQty(items?.n ?? 0) };
}

export interface SaleSummary {
  id: string; invoice_no: string; grand_total: number; sold_at: number; item_count: Qty;
  payment_method: string; staff_name: string | null;
}

export async function listSalesOn(db: ReadDb, opts: { storeId: string; since?: number; limit?: number }): Promise<SaleSummary[]> {
  const { storeId, since, limit = 200 } = opts;
  return db.getAllAsync<SaleSummary>(
    `SELECT s.id, s.invoice_no, s.grand_total, s.sold_at,
            (SELECT COALESCE(SUM(quantity),0) FROM sale_items si WHERE si.sale_id = s.id) AS item_count,
            COALESCE((SELECT type FROM payments WHERE sale_id = s.id LIMIT 1), 'credit') AS payment_method,
            (SELECT name FROM staff WHERE staff.id = s.staff_id) AS staff_name
     FROM sales s WHERE s.store_id=? AND s.status='completed' ${since ? 'AND s.sold_at >= ?' : ''}
     ORDER BY s.sold_at DESC LIMIT ?`,
    since ? [storeId, since, limit] : [storeId, limit],
  );
}

export interface BestSeller { name: string; qty: Qty; revenue: number }

export async function bestSellersOn(db: ReadDb, storeId: string, since: number, limit = 5): Promise<BestSeller[]> {
  return db.getAllAsync<BestSeller>(
    `SELECT si.product_name_snapshot AS name, SUM(si.quantity) AS qty, SUM(si.line_total) AS revenue
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id=? AND s.status='completed' AND s.sold_at>=?
     GROUP BY si.product_name_snapshot
     ORDER BY qty DESC LIMIT ?`, [storeId, since, limit],
  );
}

export interface LowStockItem { id: string; name: string; stock: Qty; threshold: Qty | null }

export async function lowStockProductsOn(db: ReadDb, storeId: string, limit = 20): Promise<LowStockItem[]> {
  return db.getAllAsync<LowStockItem>(
    `SELECT p.id, p.name, p.low_stock_threshold AS threshold,
            COALESCE((SELECT SUM(quantity_delta) FROM stock_movements sm WHERE sm.product_id = p.id), 0) AS stock
     FROM products p
     WHERE p.store_id=? AND p.active=1 AND p.deleted_at IS NULL AND p.track_inventory=1
       AND COALESCE((SELECT SUM(quantity_delta) FROM stock_movements sm WHERE sm.product_id = p.id), 0)
           <= COALESCE(p.low_stock_threshold, ?)
     ORDER BY stock ASC LIMIT ?`, [storeId, DEFAULT_LOW_STOCK, limit],
  );
}

interface ReorderProductStockRow { product_id: string; product_name: string; current_stock: number }
interface ReorderDailySalesRow { product_id: string; sale_date: string; quantity: number }

export interface ReorderRow {
  product_id: string;
  product_name: string;
  current_stock: Qty;
  units_per_day: number;
  days_of_stock_left: number | null;
  suggested_quantity: number;
  urgency: 'critical' | 'low' | 'ok';
}

export async function getReorderSuggestionsOn(db: ReadDb, storeId: string, now: number = Date.now()): Promise<ReorderRow[]> {
  const since = now - 28 * 86_400_000;

  const products = await db.getAllAsync<ReorderProductStockRow>(
    `SELECT p.id AS product_id, p.name AS product_name,
            COALESCE(SUM(sm.quantity_delta), 0) AS current_stock
     FROM products p
     LEFT JOIN stock_movements sm ON sm.product_id = p.id
     WHERE p.store_id=? AND p.active=1 AND p.deleted_at IS NULL AND p.track_inventory=1
     GROUP BY p.id, p.name`,
    [storeId],
  );

  const dailySales = await db.getAllAsync<ReorderDailySalesRow>(
    `SELECT product_id, sale_date, SUM(quantity) AS quantity
     FROM (
       SELECT si.product_id AS product_id,
              date(s.sold_at / 1000, 'unixepoch', 'localtime') AS sale_date,
              si.quantity AS quantity
       FROM sale_items si
       JOIN sales s ON s.id = si.sale_id
       JOIN products p ON p.id = si.product_id
       WHERE s.store_id=? AND s.status='completed' AND s.sold_at >= ?
         AND p.store_id=? AND p.active=1 AND p.deleted_at IS NULL AND p.track_inventory=1
       UNION ALL
       SELECT ri.product_id AS product_id,
              date(r.created_at / 1000, 'unixepoch', 'localtime') AS sale_date,
              -ri.quantity AS quantity
       FROM return_items ri
       JOIN returns r ON r.id = ri.return_id
       JOIN products p ON p.id = ri.product_id
       WHERE r.store_id=? AND r.created_at >= ?
         AND p.store_id=? AND p.active=1 AND p.deleted_at IS NULL AND p.track_inventory=1
     )
     GROUP BY product_id, sale_date`,
    [storeId, since, storeId, storeId, since, storeId],
  );

  const pointsByProduct = new Map<string, SalesPoint[]>();
  for (const row of dailySales) {
    const points = pointsByProduct.get(row.product_id) ?? [];
    points.push({ date: row.sale_date, quantity: row.quantity / 1000 });
    pointsByProduct.set(row.product_id, points);
  }

  const urgencyRank: Record<ReorderRow['urgency'], number> = { critical: 0, low: 1, ok: 2 };

  return products
    .map((product) => {
      const suggestion = suggestReorder(pointsByProduct.get(product.product_id) ?? [], product.current_stock / 1000, {
        lookbackDays: 14,
        fallbackLookbackDays: 28,
        coverDays: 7,
      });
      return {
        product_id: product.product_id,
        product_name: product.product_name,
        current_stock: asQty(product.current_stock),
        units_per_day: suggestion.unitsPerDay,
        days_of_stock_left: suggestion.daysOfStockLeft,
        suggested_quantity: suggestion.suggestedQuantity,
        urgency: suggestion.urgency,
      };
    })
    .filter((row) => !(row.suggested_quantity === 0 && row.urgency === 'ok'))
    .sort((a, b) =>
      urgencyRank[a.urgency] - urgencyRank[b.urgency]
      || (a.days_of_stock_left ?? Number.POSITIVE_INFINITY) - (b.days_of_stock_left ?? Number.POSITIVE_INFINITY)
      || b.suggested_quantity - a.suggested_quantity,
    );
}

export interface PurchaseSummary {
  id: string; reference_no: string; supplier_name: string | null; total: number; purchased_at: number; item_count: Qty;
}

export async function listPurchasesOn(db: ReadDb, storeId: string, limit = 50): Promise<PurchaseSummary[]> {
  return db.getAllAsync<PurchaseSummary>(
    `SELECT p.id, p.reference_no, s.name AS supplier_name, p.total, p.purchased_at,
            (SELECT COALESCE(SUM(quantity),0) FROM purchase_items pi WHERE pi.purchase_id = p.id) AS item_count
     FROM purchases p LEFT JOIN suppliers s ON s.id = p.supplier_id
     WHERE p.store_id=? AND p.status='received'
     ORDER BY p.purchased_at DESC LIMIT ?`, [storeId, limit],
  );
}

export interface SalesExportRow {
  invoice_no: string; sold_at: number; product: string; quantity: Qty;
  unit_price: number; line_total: number; grand_total: number;
}

export async function salesExportRowsOn(db: ReadDb, storeId: string): Promise<SalesExportRow[]> {
  return db.getAllAsync<SalesExportRow>(
    `SELECT s.invoice_no, s.sold_at, si.product_name_snapshot AS product, si.quantity,
            si.unit_price, si.line_total, s.grand_total
     FROM sale_items si JOIN sales s ON s.id = si.sale_id
     WHERE s.store_id=? AND s.status='completed'
     ORDER BY s.sold_at DESC, si.rowid`, [storeId],
  );
}
