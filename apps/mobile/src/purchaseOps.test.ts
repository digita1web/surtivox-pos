import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { DatabaseSync } from 'node:sqlite';
import { asMinor } from '@surtivox/pos-core';
import { createPurchaseOn, type PurchaseLine } from './purchaseOps.ts';
import { NOW, adapter, all, countOf, makeIds, memoryDb, milli, one, stockMilliOf, u } from './moneyKit.test.ts';

function setup(): DatabaseSync {
  const db = memoryDb();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p4','s1','Cable',1800,2500,'m',1,?,?,'d1')").run(NOW, NOW);
  db.prepare("INSERT INTO suppliers (id,store_id,name,created_at,updated_at,device_id) VALUES ('su1','s1','Proveedor',?,?,'d1')").run(NOW, NOW);
  return db;
}

const line = (productId: string, name: string, quantity: number, unitCost: number): PurchaseLine => ({ productId, name, quantity: milli(quantity), unitCost: asMinor(unitCost) });

test('una compra de unidades enteras guarda compra, renglones, movimientos y el nuevo costo', async () => {
  const db = setup();
  const r = await createPurchaseOn(adapter(db), makeIds(), 's1', 'su1', [line('p1', 'Arroz', 10000, 1100), line('p3', 'Aceite', 2000, 9500)], undefined, NOW);
  assert.deepEqual({ ...r }, { referenceNo: 'PO-0001', total: 30000, itemCount: 2 });
  const purchase = one<{ total: number; supplier_id: string; status: string }>(db, 'SELECT total, supplier_id, status FROM purchases');
  assert.deepEqual({ ...purchase }, { total: 30000, supplier_id: 'su1', status: 'received' });
  const items = all<{ product_id: string; quantity: number; unit_cost: number; line_total: number }>(db, 'SELECT product_id, quantity, unit_cost, line_total FROM purchase_items ORDER BY product_id');
  assert.deepEqual(items.map((i) => ({ ...i })), [
    { product_id: 'p1', quantity: 10000, unit_cost: 1100, line_total: 11000 },
    { product_id: 'p3', quantity: 2000, unit_cost: 9500, line_total: 19000 },
  ]);
  assert.equal(stockMilliOf(db, 'p1'), 110000);
  assert.equal(stockMilliOf(db, 'p3'), 52000);
  assert.deepEqual(all(db, 'SELECT id, cost_price FROM products WHERE id IN (\'p1\',\'p3\') ORDER BY id').map((x) => ({ ...x })), [{ id: 'p1', cost_price: 1100 }, { id: 'p3', cost_price: 9500 }]);
});

test('una compra fraccionaria de metros guarda cantidad, total y stock exactos', async () => {
  const db = setup();
  const r = await createPurchaseOn(adapter(db), makeIds(), 's1', null, [line('p4', 'Cable', 2500, 1800)], undefined, NOW);
  assert.equal(r.total, 4500);
  assert.equal(one<{ quantity: number; line_total: number }>(db, 'SELECT quantity, line_total FROM purchase_items').quantity, 2500);
  assert.equal(one<{ line_total: number }>(db, 'SELECT line_total FROM purchase_items').line_total, 4500);
  assert.equal(stockMilliOf(db, 'p4'), 2500);
});

test('cada renglón se redondea mitad lejos de cero y el total es la suma de los renglones', async () => {
  const db = setup();
  const r = await createPurchaseOn(adapter(db), makeIds(), 's1', null, [line('p4', 'Cable', 1500, 3), line('p4', 'Cable', 1500, 1801)], undefined, NOW);
  const lines = all<{ line_total: number }>(db, 'SELECT line_total FROM purchase_items ORDER BY line_total').map((x) => x.line_total);
  assert.deepEqual(lines, [5, 2702]);
  assert.equal(r.total, 2707);
  assert.equal(one<{ total: number }>(db, 'SELECT total FROM purchases').total, lines.reduce((a, b) => a + b, 0));
});

test('un producto por unidad rechaza fracciones y la compra entera no deja nada escrito', async () => {
  const db = setup();
  const antes = [countOf(db, 'purchases'), countOf(db, 'purchase_items'), countOf(db, 'stock_movements')];
  await assert.rejects(createPurchaseOn(adapter(db), makeIds(), 's1', null, [line('p4', 'Cable', 1000, 1800), line('p1', 'Arroz', 1500, 1000)], undefined, NOW), /Arroz solo admite unidades enteras/);
  assert.deepEqual([countOf(db, 'purchases'), countOf(db, 'purchase_items'), countOf(db, 'stock_movements')], antes);
  assert.equal(stockMilliOf(db, 'p4'), 0);
});

test('sin renglones con cantidad se rechaza', async () => {
  const db = setup();
  await assert.rejects(createPurchaseOn(adapter(db), makeIds(), 's1', null, [line('p1', 'Arroz', 0, 1000), line('p3', 'Aceite', -1000, 1)], undefined, NOW), /al menos un artículo/);
  assert.equal(countOf(db, 'purchases'), 0);
});

test('los números de referencia son consecutivos y la nota se guarda', async () => {
  const db = setup();
  const a = adapter(db);
  const ids = makeIds();
  const one1 = await createPurchaseOn(a, ids, 's1', null, [line('p1', 'Arroz', u(1), 1000)], 'primera', NOW);
  const two = await createPurchaseOn(a, ids, 's1', null, [line('p1', 'Arroz', u(1), 1000)], undefined, NOW + 1);
  assert.deepEqual([one1.referenceNo, two.referenceNo], ['PO-0001', 'PO-0002']);
  assert.equal(one<{ note: string }>(db, "SELECT note FROM purchases WHERE reference_no='PO-0001'").note, 'primera');
});
