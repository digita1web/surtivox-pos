import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { asMinor, asQty, multiplyByQty } from '@surtivox/pos-core';
import { checkoutSaleOn, type CheckoutProduct } from './checkoutOps.ts';
import { processReturnOn } from './returnOps.ts';
import { voidSaleOn } from './saleOps.ts';
import { reportSummaryOn } from './reportOps.ts';
import { ARROZ, NOW, adapter, all, countOf, makeIds, memoryDb, milli, one, stockMilliOf, u } from './moneyKit.test.ts';

const CABLE: CheckoutProduct = { id: 'p4', name: 'Cable', selling_price: 2500, cost_price: 1800, tax_bps: 0, track_inventory: 1 };
const cash = (received: number) => ({ paymentMethod: 'cash' as const, received: asMinor(received) });
const metros = (n: number) => ({ product: CABLE, quantity: milli(n) });

function withCable(): DatabaseSync {
  const db = memoryDb();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p4','s1','Cable',1800,2500,'m',1,?,?,'d1')").run(NOW, NOW);
  db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,reference_type,created_at,device_id) VALUES ('open4','s1','p4','opening_stock',100000,'opening',?,'d1')").run(NOW);
  return db;
}

test('se vende 1,5 metros de un producto en metros: total, renglón, pago y stock exactos', async () => {
  const db = withCable();
  const r = await checkoutSaleOn(adapter(db), makeIds(), 's1', [metros(1500)], cash(4000), NOW);
  assert.equal(r.grandTotal, 3750);
  assert.equal(r.change, 250);
  assert.equal(r.lines[0]!.quantity, 1500);
  const item = one<{ quantity: number; line_total: number }>(db, 'SELECT quantity, line_total FROM sale_items');
  assert.deepEqual({ ...item }, { quantity: 1500, line_total: 3750 });
  assert.equal(one<{ amount: number }>(db, 'SELECT amount FROM payments').amount, 3750);
  assert.equal(stockMilliOf(db, 'p4'), 98500);
});

test('un producto por unidad rechaza fracciones y no escribe nada', async () => {
  const db = withCable();
  await assert.rejects(checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: ARROZ, quantity: milli(1500) }], cash(5000), NOW), /Arroz solo admite unidades enteras/);
  assert.equal(countOf(db, 'sales'), 0);
  assert.equal(countOf(db, 'sale_items'), 0);
  assert.equal(stockMilliOf(db, 'p1'), 100000);
});

test('una cantidad fraccionaria en un producto de texto libre desconocido tampoco se acepta', async () => {
  const db = withCable();
  db.exec("UPDATE products SET unit='bolsa' WHERE id='p4'");
  await assert.rejects(checkoutSaleOn(adapter(db), makeIds(), 's1', [metros(500)], cash(5000), NOW), /solo admite unidades enteras/);
});

test('la bandera sale de la tabla units y no de lo que mande la pantalla', async () => {
  const db = withCable();
  const forjado = { ...CABLE, allowFraction: true } as CheckoutProduct;
  db.exec("UPDATE products SET unit='unit' WHERE id='p4'");
  await assert.rejects(checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: forjado, quantity: milli(500) }], cash(5000), NOW), /solo admite unidades enteras/);
});

test('una venta rápida (sin producto) solo admite unidades enteras', async () => {
  const db = withCable();
  const quick: CheckoutProduct = { id: 'quick-1', name: 'Varios', selling_price: 700, cost_price: 0, tax_bps: 0, isQuick: true };
  await assert.rejects(checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: quick, quantity: milli(500) }], cash(5000), NOW), /solo admite unidades enteras/);
  await checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: quick, quantity: u(2) }], cash(5000), NOW);
  assert.equal(countOf(db, 'sales'), 1);
});

test('la línea fraccionaria se redondea mitad lejos de cero y el total es la suma de las líneas', async () => {
  const db = withCable();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p5','s1','Tornillo',1,3,'kg',1,?,?,'d1')").run(NOW, NOW);
  const tornillo: CheckoutProduct = { id: 'p5', name: 'Tornillo', selling_price: 3, cost_price: 1, tax_bps: 0, track_inventory: 1 };
  const r = await checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: tornillo, quantity: milli(1500) }, metros(1500)], cash(10000), NOW);
  assert.deepEqual(r.lines.map((l) => l.lineTotal), [5, 3750]);
  assert.equal(r.grandTotal, 3755);
});

test('devolver una parte fraccionaria reembolsa lo proporcional y repone el stock exacto', async () => {
  const db = withCable();
  const a = adapter(db);
  const ids = makeIds();
  await checkoutSaleOn(a, ids, 's1', [metros(2500)], cash(7000), NOW);
  const itemId = one<{ id: string }>(db, 'SELECT id FROM sale_items').id;
  const r = await processReturnOn(a, ids, 's1', one<{ id: string }>(db, 'SELECT id FROM sales').id, [{ saleItemId: itemId, quantity: milli(1000) }], 'cash', undefined, NOW);
  assert.equal(r.grandTotal, 2500);
  assert.equal(r.lines[0]!.quantity, 1000);
  assert.equal(stockMilliOf(db, 'p4'), 100000 - 2500 + 1000);
});

test('las devoluciones fraccionarias suman exactamente lo cobrado, sin residuo', async () => {
  const db = withCable();
  const a = adapter(db);
  const ids = makeIds();
  await checkoutSaleOn(a, ids, 's1', [metros(2500)], cash(7000), NOW);
  const saleId = one<{ id: string }>(db, 'SELECT id FROM sales').id;
  const itemId = one<{ id: string }>(db, 'SELECT id FROM sale_items').id;
  let total = 0;
  for (const q of [700, 300, 1500]) {
    total += (await processReturnOn(a, ids, 's1', saleId, [{ saleItemId: itemId, quantity: milli(q) }], 'cash', undefined, NOW)).grandTotal;
  }
  assert.equal(total, 6250);
  assert.equal(stockMilliOf(db, 'p4'), 100000);
});

test('no se puede devolver más de lo que queda y el mensaje usa la coma decimal', async () => {
  const db = withCable();
  const a = adapter(db);
  const ids = makeIds();
  await checkoutSaleOn(a, ids, 's1', [metros(2500)], cash(7000), NOW);
  const saleId = one<{ id: string }>(db, 'SELECT id FROM sales').id;
  const itemId = one<{ id: string }>(db, 'SELECT id FROM sale_items').id;
  await processReturnOn(a, ids, 's1', saleId, [{ saleItemId: itemId, quantity: milli(1000) }], 'cash', undefined, NOW);
  await assert.rejects(processReturnOn(a, ids, 's1', saleId, [{ saleItemId: itemId, quantity: milli(2000) }], 'cash', undefined, NOW), /No puedes devolver más de 1,5 de Cable/);
});

test('anular una venta fraccionaria devuelve al stock exactamente lo vendido', async () => {
  const db = withCable();
  const a = adapter(db);
  const ids = makeIds();
  await checkoutSaleOn(a, ids, 's1', [metros(1250)], cash(4000), NOW);
  assert.equal(stockMilliOf(db, 'p4'), 98750);
  await voidSaleOn(a, ids, 's1', one<{ id: string }>(db, 'SELECT id FROM sales').id);
  assert.equal(stockMilliOf(db, 'p4'), 100000);
});

test('el reporte calcula la utilidad con costo por cantidad fraccionaria', async () => {
  const db = withCable();
  const a = adapter(db);
  await checkoutSaleOn(a, makeIds(), 's1', [metros(1500)], cash(4000), NOW);
  const r = await reportSummaryOn(a, 's1', 0);
  assert.deepEqual({ ...r }, { totalSales: 3750, transactions: 1, itemsSold: 1500, grossProfit: 3750 - 2700, discountTotal: 0, refundTotal: 0 });
});

test('devolver parte de una venta fraccionaria ajusta unidades vendidas y utilidad', async () => {
  const db = withCable();
  const a = adapter(db);
  const ids = makeIds();
  await checkoutSaleOn(a, ids, 's1', [metros(1500)], cash(4000), NOW);
  await processReturnOn(a, ids, 's1', one<{ id: string }>(db, 'SELECT id FROM sales').id, [{ saleItemId: one<{ id: string }>(db, 'SELECT id FROM sale_items').id, quantity: milli(500) }], 'cash', undefined, NOW + 1);
  const r = await reportSummaryOn(a, 's1', 0);
  assert.equal(r.itemsSold, 1000);
  assert.equal(r.refundTotal, 1250);
  assert.equal(r.grossProfit, (3750 - 2700) - (1250 - 900));
});

test('devolver todo deja la utilidad en cero aunque el costo se redondee', async () => {
  for (const cost of [1801, 1799, 3, 7, 999]) {
    const db = withCable();
    db.exec(`UPDATE products SET cost_price=${cost} WHERE id='p4'`);
    const a = adapter(db);
    const ids = makeIds();
    await checkoutSaleOn(a, ids, 's1', [{ product: { ...CABLE, cost_price: cost }, quantity: milli(1500) }], cash(4000), NOW);
    await processReturnOn(a, ids, 's1', one<{ id: string }>(db, 'SELECT id FROM sales').id, [{ saleItemId: one<{ id: string }>(db, 'SELECT id FROM sale_items').id, quantity: milli(1500) }], 'cash', undefined, NOW + 1);
    const r = await reportSummaryOn(a, 's1', 0);
    assert.equal(r.grossProfit, 0, `costo ${cost}`);
    assert.equal(r.itemsSold, 0, `costo ${cost}`);
  }
});

test('el redondeo del costo en SQL coincide con multiplyByQty para muchas combinaciones', () => {
  const db = memoryDb();
  const sql = db.prepare('SELECT CAST((CAST(? AS INTEGER) * CAST(? AS INTEGER) + 500) / 1000 AS INTEGER) AS v');
  for (let c = 0; c <= 3000; c += 37) {
    for (let q = 1; q <= 5000; q += 113) {
      assert.equal(Number((sql.get(c, q) as { v: number }).v), multiplyByQty(asMinor(c), asQty(q)), `costo ${c} x ${q}`);
    }
  }
});

test('los movimientos de stock de una venta fraccionaria quedan en milésimas', async () => {
  const db = withCable();
  await checkoutSaleOn(adapter(db), makeIds(), 's1', [metros(1500)], cash(4000), NOW);
  const m = all<{ quantity_delta: number; type: string }>(db, "SELECT quantity_delta, type FROM stock_movements WHERE product_id='p4' ORDER BY quantity_delta DESC");
  assert.deepEqual(m.map((x) => ({ ...x })), [{ quantity_delta: 100000, type: 'opening_stock' }, { quantity_delta: -1500, type: 'sale' }]);
});


test('el recibo trae el precio unitario real de cada renglón y no uno derivado', async () => {
  const db = withCable();
  const r = await checkoutSaleOn(adapter(db), makeIds(), 's1', [metros(1500), { product: ARROZ, quantity: u(3) }], cash(20000), NOW);
  assert.deepEqual(r.lines.map((l) => ({ name: l.name, quantity: l.quantity, unitPrice: l.unitPrice, lineTotal: l.lineTotal })), [
    { name: 'Cable', quantity: 1500, unitPrice: 2500, lineTotal: 3750 },
    { name: 'Arroz', quantity: 3000, unitPrice: 2000, lineTotal: 6000 },
  ]);
});

test('el precio unitario del recibo es el de la venta aunque el renglón se redondee', async () => {
  const db = withCable();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p5','s1','Tornillo',1,3,'kg',1,?,?,'d1')").run(NOW, NOW);
  const tornillo: CheckoutProduct = { id: 'p5', name: 'Tornillo', selling_price: 3, cost_price: 1, tax_bps: 0, track_inventory: 1 };
  const r = await checkoutSaleOn(adapter(db), makeIds(), 's1', [{ product: tornillo, quantity: milli(1500) }], cash(100), NOW);
  assert.deepEqual({ unitPrice: r.lines[0]!.unitPrice, lineTotal: r.lines[0]!.lineTotal }, { unitPrice: 3, lineTotal: 5 });
});
