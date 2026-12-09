import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { asMinor, suggestReorder, type SalesPoint } from '@surtivox/pos-core';
import { checkoutSaleOn, type CheckoutProduct } from './checkoutOps.ts';
import { processReturnOn } from './returnOps.ts';
import { createPurchaseOn } from './purchaseOps.ts';
import { voidSaleOn } from './saleOps.ts';
import {
  DEFAULT_LOW_STOCK, bestSellersOn, getReorderSuggestionsOn, isLowStock, listPurchasesOn, listSalesOn,
  lowStockProductsOn, salesExportRowsOn, todayStatsOn,
} from './readOps.ts';
import { ACEITE, ARROZ, NOW, adapter, all, makeIds, memoryDb, milli, one, u } from './moneyKit.test.ts';

const DAY = 86_400_000;
const CABLE: CheckoutProduct = { id: 'p4', name: 'Cable', selling_price: 2500, cost_price: 1800, tax_bps: 0, track_inventory: 1 };
const cash = (received: number) => ({ paymentMethod: 'cash' as const, received: asMinor(received) });

function setup(): DatabaseSync {
  const db = memoryDb();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p4','s1','Cable',1800,2500,'m',1,?,?,'d1')").run(NOW, NOW);
  db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,reference_type,created_at,device_id) VALUES ('open4','s1','p4','opening_stock',100000,'opening',?,'d1')").run(NOW);
  db.prepare("INSERT INTO suppliers (id,store_id,name,created_at,updated_at,device_id) VALUES ('su1','s1','Proveedor',?,?,'d1')").run(NOW, NOW);
  return db;
}

const idsPorBase = new WeakMap<DatabaseSync, ReturnType<typeof makeIds>>();
const idsDe = (db: DatabaseSync) => idsPorBase.get(db) ?? (idsPorBase.set(db, makeIds('v')), idsPorBase.get(db)!);

async function sell(db: DatabaseSync, lines: { product: CheckoutProduct; quantity: number }[], at: number) {
  return checkoutSaleOn(adapter(db), idsDe(db), 's1', lines.map((l) => ({ product: l.product, quantity: milli(l.quantity) })), cash(1_000_000), at);
}

test('el umbral de stock bajo por defecto son 5 unidades, en milésimas', () => {
  assert.equal(DEFAULT_LOW_STOCK, 5000);
});

test('isLowStock compara el stock en milésimas con el umbral o con 5 unidades', () => {
  const p = (stock: number, threshold: number | null = null, track = 1) => ({ stock: milli(stock), low_stock_threshold: threshold === null ? null : milli(threshold), track_inventory: track });
  assert.equal(isLowStock(p(5000)), true);
  assert.equal(isLowStock(p(5001)), false);
  assert.equal(isLowStock(p(1)), true);
  assert.equal(isLowStock(p(0)), false);
  assert.equal(isLowStock(p(2500, 2500)), true);
  assert.equal(isLowStock(p(2501, 2500)), false);
  assert.equal(isLowStock(p(4000, null, 0)), false);
});

test('el resumen del día suma unidades vendidas con fracciones, y las devoluciones no entran', async () => {
  const db = setup();
  await sell(db, [{ product: ARROZ, quantity: 3000 }, { product: CABLE, quantity: 1500 }], NOW);
  const r = await todayStatsOn(adapter(db), 's1', NOW - 1000);
  assert.deepEqual({ ...r }, { totalSales: 9750, orders: 1, itemsSold: 4500 });
  const vacio = await todayStatsOn(adapter(db), 's1', NOW + 1000);
  assert.deepEqual({ ...vacio }, { totalSales: 0, orders: 0, itemsSold: 0 });
});

test('la lista de ventas trae la cantidad de cada venta en milésimas', async () => {
  const db = setup();
  await sell(db, [{ product: CABLE, quantity: 2500 }], NOW);
  await sell(db, [{ product: ARROZ, quantity: 2000 }, { product: ACEITE, quantity: 1000 }], NOW + 1000);
  const ventas = await listSalesOn(adapter(db), { storeId: 's1' });
  assert.deepEqual(ventas.map((v) => v.item_count), [3000, 2500]);
  const desde = await listSalesOn(adapter(db), { storeId: 's1', since: NOW + 500 });
  assert.equal(desde.length, 1);
});

test('los más vendidos suman la cantidad por producto, con fracciones, y ordenan por cantidad', async () => {
  const db = setup();
  await sell(db, [{ product: CABLE, quantity: 2500 }, { product: ARROZ, quantity: 2000 }], NOW);
  await sell(db, [{ product: CABLE, quantity: 1250 }], NOW + 1000);
  const top = await bestSellersOn(adapter(db), 's1', 0, 5);
  assert.deepEqual(top.map((t) => ({ name: t.name, qty: t.qty, revenue: t.revenue })), [
    { name: 'Cable', qty: 3750, revenue: 9375 },
    { name: 'Arroz', qty: 2000, revenue: 4000 },
  ]);
});

test('stock bajo: usa el umbral del producto o 5 unidades, incluye el límite exacto y ordena de menos a más', async () => {
  const db = setup();
  db.exec("UPDATE products SET low_stock_threshold=2500 WHERE id='p4'");
  const mov = db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES (?,'s1',?,'adjustment',?,5,'d1')");
  mov.run('a1', 'p1', -95000);
  mov.run('a4', 'p4', -97500);
  const bajos = await lowStockProductsOn(adapter(db), 's1', 20);
  assert.deepEqual(bajos.map((b) => ({ id: b.id, stock: b.stock, threshold: b.threshold })), [
    { id: 'p4', stock: 2500, threshold: 2500 },
    { id: 'p1', stock: 5000, threshold: null },
  ]);
  mov.run('a5', 'p1', 1);
  assert.deepEqual((await lowStockProductsOn(adapter(db), 's1', 20)).map((b) => b.id), ['p4']);
});

test('los productos sin control de inventario no salen en stock bajo', async () => {
  const db = setup();
  const lista = await lowStockProductsOn(adapter(db), 's1', 20);
  assert.ok(!lista.some((p) => p.id === 'p2'));
});

test('las compras de la lista traen la cantidad total en milésimas', async () => {
  const db = setup();
  await createPurchaseOn(adapter(db), makeIds('c'), 's1', 'su1', [
    { productId: 'p4', name: 'Cable', quantity: milli(2500), unitCost: asMinor(1800) },
    { productId: 'p1', name: 'Arroz', quantity: u(10), unitCost: asMinor(1000) },
  ], undefined, NOW);
  const lista = await listPurchasesOn(adapter(db), 's1', 50);
  assert.deepEqual(lista.map((p) => ({ ref: p.reference_no, items: p.item_count, supplier: p.supplier_name })), [{ ref: 'PO-0001', items: 12500, supplier: 'Proveedor' }]);
});

test('la exportación de ventas trae la cantidad en milésimas y el precio unitario', async () => {
  const db = setup();
  await sell(db, [{ product: CABLE, quantity: 1500 }, { product: ARROZ, quantity: 3000 }], NOW);
  const filas = await salesExportRowsOn(adapter(db), 's1');
  assert.deepEqual(filas.map((f) => ({ product: f.product, quantity: f.quantity, unit_price: f.unit_price, line_total: f.line_total })), [
    { product: 'Cable', quantity: 1500, unit_price: 2500, line_total: 3750 },
    { product: 'Arroz', quantity: 3000, unit_price: 2000, line_total: 6000 },
  ]);
});

/* ------------------- sugerencia de reposición: el caso delicado ------------------- */

async function ventasPorDia(db: DatabaseSync, productId: string): Promise<SalesPoint[]> {
  const filas = all<{ d: string; q: number }>(db,
    `SELECT d, SUM(q) AS q FROM (
       SELECT date(s.sold_at / 1000, 'unixepoch', 'localtime') AS d, si.quantity AS q
       FROM sale_items si JOIN sales s ON s.id = si.sale_id WHERE si.product_id = ?
       UNION ALL
       SELECT date(r.created_at / 1000, 'unixepoch', 'localtime') AS d, -ri.quantity AS q
       FROM return_items ri JOIN returns r ON r.id = ri.return_id WHERE ri.product_id = ?
     ) GROUP BY d`, productId, productId);
  return filas.map((f) => ({ date: f.d, quantity: f.q / 1000 }));
}

test('la sugerencia de reposición da lo mismo que con unidades enteras de siempre, no valores en milésimas', async () => {
  const db = setup();
  const hoy = Date.now();
  db.exec("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('baja1','s1','p1','adjustment',-60000,1,'d1')");
  for (let d = 1; d <= 10; d++) await sell(db, [{ product: ARROZ, quantity: 3000 }], hoy - d * DAY + 3600_000);
  const stock = 100 - 60 - 30;
  const esperado = suggestReorder(await ventasPorDia(db, 'p1'), stock, { lookbackDays: 14, fallbackLookbackDays: 28, coverDays: 7 });
  const filas = await getReorderSuggestionsOn(adapter(db), 's1', hoy);
  const arroz = filas.find((f) => f.product_id === 'p1');
  assert.ok(arroz, 'con poco stock debe aparecer en la lista');
  assert.equal(arroz.current_stock, 10000);
  assert.equal(arroz.suggested_quantity, esperado.suggestedQuantity);
  assert.equal(arroz.units_per_day, esperado.unitsPerDay);
  assert.equal(arroz.urgency, esperado.urgency);
  assert.ok(arroz.suggested_quantity > 0 && arroz.suggested_quantity < 100, `una sugerencia en milésimas habría dado miles: ${arroz.suggested_quantity}`);
});

test('una venta ajustada a poco stock sugiere reponer en unidades enteras y el stock sale en milésimas', async () => {
  const db = setup();
  const hoy = Date.now();
  db.exec("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('baja','s1','p1','adjustment',-93000,1,'d1')");
  for (let d = 1; d <= 7; d++) await sell(db, [{ product: ARROZ, quantity: 1000 }], hoy - d * DAY + 3600_000);
  const arroz = (await getReorderSuggestionsOn(adapter(db), 's1', hoy)).find((f) => f.product_id === 'p1')!;
  assert.equal(arroz.current_stock, 0);
  assert.ok(Number.isInteger(arroz.suggested_quantity) && arroz.suggested_quantity > 0);
  const esperado = suggestReorder(await ventasPorDia(db, 'p1'), 0, { lookbackDays: 14, fallbackLookbackDays: 28, coverDays: 7 });
  assert.equal(arroz.suggested_quantity, esperado.suggestedQuantity);
});

test('una devolución cuenta en el stock fraccionario exacto y entra en la sugerencia', async () => {
  const db = setup();
  const ids = idsDe(db);
  const hoy = Date.now();
  db.exec("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('baja4','s1','p4','adjustment',-85000,1,'d1')");
  for (let d = 1; d <= 5; d++) await sell(db, [{ product: CABLE, quantity: 2500 }], hoy - d * DAY + 3600_000);
  const sale = one<{ id: string }>(db, 'SELECT id FROM sales ORDER BY sold_at LIMIT 1');
  const item = one<{ id: string }>(db, 'SELECT id FROM sale_items WHERE sale_id=?', sale.id);
  await processReturnOn(adapter(db), ids, 's1', sale.id, [{ saleItemId: item.id, quantity: milli(1000) }], 'cash', undefined, hoy - 5 * DAY + 7200_000);
  const cable = (await getReorderSuggestionsOn(adapter(db), 's1', hoy)).find((f) => f.product_id === 'p4');
  assert.ok(cable, 'el cable con poco stock debe aparecer');
  assert.equal(cable.current_stock, 15000 - 5 * 2500 + 1000);
  const esperado = suggestReorder(await ventasPorDia(db, 'p4'), (15000 - 12500 + 1000) / 1000, { lookbackDays: 14, fallbackLookbackDays: 28, coverDays: 7 });
  assert.equal(cable.suggested_quantity, esperado.suggestedQuantity);
});


test('una venta anulada no cuenta en el resumen, la lista, los más vendidos ni la exportación', async () => {
  const db = setup();
  const a = adapter(db);
  await sell(db, [{ product: CABLE, quantity: 1500 }], NOW);
  await sell(db, [{ product: ARROZ, quantity: 2000 }], NOW + 1000);
  const anulada = one<{ id: string }>(db, "SELECT id FROM sales WHERE invoice_no='INV-0001'").id;
  await voidSaleOn(a, idsDe(db), 's1', anulada);
  const hoy = await todayStatsOn(a, 's1', 0);
  assert.deepEqual({ ...hoy }, { totalSales: 4000, orders: 1, itemsSold: 2000 });
  assert.deepEqual((await listSalesOn(a, { storeId: 's1' })).map((v) => v.invoice_no), ['INV-0002']);
  assert.deepEqual((await bestSellersOn(a, 's1', 0, 5)).map((b) => b.name), ['Arroz']);
  assert.deepEqual((await salesExportRowsOn(a, 's1')).map((f) => f.invoice_no), ['INV-0002']);
});
