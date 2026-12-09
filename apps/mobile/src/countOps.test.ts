import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@surtivox/database';
import { asQty, qtyFromUnits } from '@surtivox/pos-core';
import type { SaleOpsDatabase } from './saleOps.ts';
import { closeCountOn, countLinesOn, expectedStockOn, lastCountAtOn, openCountOn, recordCountOn, type CountIds } from './countOps.ts';
import { countDiff, diffLabel, parseCountedQty } from './stockCount.ts';

const u = qtyFromUnits;
const milli = asQty;

type Param = string | number | null;

function testDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const m of MIGRATIONS) db.exec(m.sql);
  const store = db.prepare('INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?)');
  store.run('s1', 'Tienda', 'COP', 'es-CO', 0, 0, 0, 'd1');
  store.run('s2', 'Otra', 'COP', 'es-CO', 0, 0, 0, 'd1');
  const product = db.prepare('INSERT INTO products (id,store_id,name,cost_price,selling_price,track_inventory,created_at,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?,?)');
  product.run('p1', 's1', 'Arroz', 1000, 2000, 1, 0, 0, 'd1');
  product.run('p2', 's1', 'Bolsa', 0, 100, 0, 0, 0, 'd1');
  product.run('p3', 's1', 'Muestra', 0, 0, 1, 0, 0, 'd1');
  product.run('p9', 's2', 'Ajeno', 500, 900, 1, 0, 0, 'd1');
  const staff = db.prepare("INSERT INTO staff (id,store_id,name,role,pin_salt,pin_hash,created_at,updated_at,device_id) VALUES (?, 's1', ?, ?, 'x', 'y', 0, 0, 'd1')");
  staff.run('e1', 'Ana', 'manager');
  staff.run('e2', 'Luis', 'owner');
  const move = db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES (?,?,?,'opening_stock',?,0,'d1')");
  move.run('o1', 's1', 'p1', 10000);
  move.run('o3', 's1', 'p3', 4000);
  return db;
}

function adapter(db: DatabaseSync): SaleOpsDatabase {
  return {
    getFirstAsync: async (sql: string, params: readonly Param[] = []) => db.prepare(sql).get(...params) ?? null,
    getAllAsync: async (sql: string, params: readonly Param[] = []) => db.prepare(sql).all(...params),
    runAsync: async (sql: string, params: readonly Param[] = []) => {
      const r = db.prepare(sql).run(...params);
      return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
    },
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN');
      try { await task(); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  } as unknown as SaleOpsDatabase;
}

let serial = 0;

function ids(start = 1000): CountIds {
  let t = start;
  return { newId: () => `id-${++serial}`, deviceId: 'd1', now: () => ++t };
}

const stock = (db: DatabaseSync, id: string) => Number((db.prepare('SELECT COALESCE(SUM(quantity_delta),0) AS n FROM stock_movements WHERE product_id=?').get(id) as { n: number }).n) / 1000;
const movements = (db: DatabaseSync) => db.prepare('SELECT * FROM stock_movements ORDER BY id').all().map((r) => ({ ...r }));
const count = (db: DatabaseSync, sql: string) => Number((db.prepare(sql).get() as { n: number }).n);

test('countDiff separates shortage, surplus and no difference and values units at cost', () => {
  assert.deepEqual(countDiff(u(10), u(7), 1000), { delta: -3000, kind: 'faltante', units: 3000, value: 3000 });
  assert.deepEqual(countDiff(u(10), u(12), 1000), { delta: 2000, kind: 'sobrante', units: 2000, value: 2000 });
  assert.deepEqual(countDiff(u(5), u(5), 1000), { delta: 0, kind: 'sin_diferencia', units: 0, value: 0 });
  assert.deepEqual(countDiff(milli(-2000), u(5), 300), { delta: 7000, kind: 'sobrante', units: 7000, value: 2100 });
  assert.equal(countDiff(u(4), u(1), 0).value, 0);
  assert.equal(countDiff(u(4), u(1), -50).value, 0);
});

test('countDiff valora las fracciones y redondea mitad lejos de cero', () => {
  assert.deepEqual(countDiff(milli(12500), milli(12250), 1800), { delta: -250, kind: 'faltante', units: 250, value: 450 });
  assert.equal(countDiff(milli(1000), milli(750), 1801).value, 450);
  assert.equal(countDiff(milli(1000), milli(750), 1803).value, 451);
  assert.equal(countDiff(milli(1000), milli(1250), 1803).value, 451);
});

test('parseCountedQty acepta fracciones solo si la unidad las permite', () => {
  assert.equal(parseCountedQty(' 12 ', false), 12000);
  assert.equal(parseCountedQty('0', false), 0);
  assert.equal(parseCountedQty('12', true), 12000);
  assert.equal(parseCountedQty('1,5', true), 1500);
  assert.equal(parseCountedQty('1.25', true), 1250);
  assert.equal(parseCountedQty('0,001', true), 1);
  for (const bad of ['', '-1', 'abc', '12345678', '1,5,5', '1,0005']) {
    assert.equal(parseCountedQty(bad, false), null, bad);
    assert.equal(parseCountedQty(bad, true), null, bad);
  }
  for (const frac of ['1.5', '1,5', '0,001']) assert.equal(parseCountedQty(frac, false), null, frac);
});

test('diffLabel uses neutral wording', () => {
  assert.equal(diffLabel({ kind: 'faltante', units: u(1) }), 'Faltante: 1 unidad');
  assert.equal(diffLabel({ kind: 'sobrante', units: u(3) }), 'Sobrante: 3 unidades');
  assert.equal(diffLabel({ kind: 'sin_diferencia', units: u(0) }), 'Sin diferencia');
});

test('diffLabel muestra fracciones con coma y solo uno exacto va en singular', () => {
  assert.equal(diffLabel({ kind: 'faltante', units: milli(1500) }), 'Faltante: 1,5 unidades');
  assert.equal(diffLabel({ kind: 'sobrante', units: milli(250) }), 'Sobrante: 0,25 unidades');
  assert.equal(diffLabel({ kind: 'faltante', units: milli(1) }), 'Faltante: 0,001 unidades');
});

test('a shortage inserts one adjustment linked to the count and leaves old movements untouched', async () => {
  const db = testDb();
  const before = movements(db);
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  const r = await recordCountOn(a, ids(2000), k, 'p1', u(7));
  assert.equal(r.expected, 10000);
  assert.equal(r.kind, 'faltante');
  assert.equal(r.value, 3000);
  assert.equal(stock(db, 'p1'), 7);
  const after = movements(db);
  assert.deepEqual(after.filter((m) => before.some((b) => b.id === m.id)), before);
  const adj = after.find((m) => m.id === r.movementId)!;
  assert.equal(adj.type, 'adjustment');
  assert.equal(adj.quantity_delta, -3000);
  assert.equal(adj.reference_type, 'stock_count');
  assert.equal(adj.reference_id, k);
  const line = db.prepare('SELECT * FROM stock_count_lines WHERE id=?').get(r.lineId) as Record<string, unknown>;
  assert.equal(line.unit_cost, 1000);
  assert.equal(line.movement_id, r.movementId);
  assert.equal((db.prepare('SELECT staff_id FROM stock_counts WHERE id=?').get(k) as { staff_id: string }).staff_id, 'e1');
});

test('a surplus adds stock and no difference records the line without a movement', async () => {
  const db = testDb();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', null);
  const over = await recordCountOn(a, ids(2000), k, 'p1', u(12));
  assert.equal(over.delta, 2000);
  assert.equal(stock(db, 'p1'), 12);
  const moves = count(db, 'SELECT COUNT(*) AS n FROM stock_movements');
  const same = await recordCountOn(a, ids(3000), k, 'p3', u(4));
  assert.equal(same.kind, 'sin_diferencia');
  assert.equal(same.movementId, null);
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM stock_movements'), moves);
  assert.equal(count(db, 'SELECT COUNT(*) AS n FROM stock_count_lines'), 2);
});

test('the expected stock is read at confirm time, so a sale during the count is not counted as missing', async () => {
  const db = testDb();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  assert.equal(await expectedStockOn(a, 'p1'), 10000);
  db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('v1','s1','p1','sale',-1000,5,'d1')").run();
  const r = await recordCountOn(a, ids(2000), k, 'p1', u(9));
  assert.equal(r.expected, 9000);
  assert.equal(r.kind, 'sin_diferencia');
});

test('counting the same product again adjusts from the stock left by the first count', async () => {
  const db = testDb();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  await recordCountOn(a, ids(2000), k, 'p1', u(7));
  const again = await recordCountOn(a, ids(3000), k, 'p1', u(8));
  assert.equal(again.expected, 7000);
  assert.equal(again.delta, 1000);
  assert.equal(stock(db, 'p1'), 8);
  assert.deepEqual((await countLinesOn(a, k)).map((l) => l.counted_qty), [8000, 7000]);
});

test('invalid counts are rejected and leave nothing behind', async () => {
  const db = testDb();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  const snapshot = () => [count(db, 'SELECT COUNT(*) AS n FROM stock_movements'), count(db, 'SELECT COUNT(*) AS n FROM stock_count_lines')];
  const start = snapshot();
  await assert.rejects(recordCountOn(a, ids(), k, 'p1', milli(-1000)), /no es válida/);
  await assert.rejects(recordCountOn(a, ids(), k, 'p1', milli(1500)), /solo admite unidades enteras/);
  await assert.rejects(recordCountOn(a, ids(), k, 'p2', u(3)), /no controla inventario/);
  await assert.rejects(recordCountOn(a, ids(), k, 'p9', u(3)), /no existe en esta tienda/);
  await assert.rejects(recordCountOn(a, ids(), 'nada', 'p1', u(3)), /no existe/);
  db.prepare("UPDATE products SET deleted_at=1 WHERE id='p3'").run();
  await assert.rejects(recordCountOn(a, ids(), k, 'p3', u(3)), /no existe en esta tienda/);
  assert.equal(await closeCountOn(a, ids(), k), true);
  await assert.rejects(recordCountOn(a, ids(), k, 'p1', u(3)), /ya se terminó/);
  assert.deepEqual(snapshot(), start);
});

test('an open count is resumed by the same person and a closed one starts fresh', async () => {
  const db = testDb();
  const a = adapter(db);
  const k1 = await openCountOn(a, ids(), 's1', 'e1');
  assert.equal(await openCountOn(a, ids(), 's1', 'e1'), k1);
  const other = await openCountOn(a, { ...ids(), newId: () => 'otro' }, 's1', 'e2');
  assert.notEqual(other, k1);
  const noStaff = await openCountOn(a, { ...ids(), newId: () => 'sin' }, 's1', null);
  assert.equal(await openCountOn(a, ids(), 's1', null), noStaff);
  assert.equal(await closeCountOn(a, ids(), k1), true);
  assert.equal(await closeCountOn(a, ids(), k1), false);
  const v = db.prepare('SELECT status, closed_at, version FROM stock_counts WHERE id=?').get(k1) as Record<string, unknown>;
  assert.equal(v.status, 'closed');
  assert.equal(v.version, 2);
  assert.ok(Number(v.closed_at) > 0);
  assert.notEqual(await openCountOn(a, { ...ids(), newId: () => 'nuevo' }, 's1', 'e1'), k1);
});

test('lastCountAt is the latest counted line of the store', async () => {
  const db = testDb();
  const a = adapter(db);
  assert.equal(await lastCountAtOn(a, 's1'), null);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  assert.equal(await lastCountAtOn(a, 's1'), null);
  await recordCountOn(a, ids(5000), k, 'p1', u(10));
  assert.equal(await lastCountAtOn(a, 's1'), 5001);
  assert.equal(await lastCountAtOn(a, 's2'), null);
});

test('search finds tracked products by name without accents, barcode or sku', async () => {
  const { searchCountable, productForCode } = await import('./stockCount.ts');
  const list = [
    { id: 'a', name: 'Café Águila Roja 250 g', barcode: '7702032', sku: 'CAF1', track_inventory: 1 },
    { id: 'b', name: 'Bolsa plástica', barcode: '111', sku: null, track_inventory: 0 },
    { id: 'c', name: 'Cafetera', barcode: null, sku: null },
  ];
  assert.deepEqual(searchCountable(list, 'cafe aguila').map((p) => p.id), ['a']);
  assert.deepEqual(searchCountable(list, 'CAFE').map((p) => p.id), ['a', 'c']);
  assert.deepEqual(searchCountable(list, '7702032').map((p) => p.id), ['a']);
  assert.deepEqual(searchCountable(list, 'caf1').map((p) => p.id), ['a']);
  assert.deepEqual(searchCountable(list, 'bolsa'), []);
  assert.deepEqual(searchCountable(list, '  '), []);
  assert.equal(productForCode(list, '7702032')?.id, 'a');
  assert.equal(productForCode(list, '111'), null);
  assert.equal(productForCode(list, ''), null);
});

test('periodRange covers today from midnight, rolling windows and everything', async () => {
  const { periodRange } = await import('./stockCount.ts');
  const now = new Date(2026, 10, 16, 15, 30).getTime();
  assert.deepEqual(periodRange('hoy', now), { from: new Date(2026, 10, 16).getTime(), to: now + 1 });
  assert.equal(periodRange('7d', now).from, now - 7 * 86_400_000);
  assert.equal(periodRange('30d', now).from, now - 30 * 86_400_000);
  assert.deepEqual(periodRange('todo', now), { from: 0, to: now + 1 });
});


function withCable(): DatabaseSync {
  const db = testDb();
  db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,created_at,updated_at,device_id) VALUES ('p4','s1','Cable',1800,2500,'m',1,0,0,'d1')").run();
  db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('o4','s1','p4','opening_stock',12500,0,'d1')").run();
  return db;
}

test('un producto en metros se cuenta con fracciones y el ajuste es exacto', async () => {
  const db = withCable();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  const r = await recordCountOn(a, ids(2000), k, 'p4', milli(12250));
  assert.equal(r.expected, 12500);
  assert.equal(r.delta, -250);
  assert.equal(r.kind, 'faltante');
  assert.equal(r.units, 250);
  assert.equal(r.value, 450);
  assert.equal(stock(db, 'p4') * 1000, 12250);
  const line = db.prepare('SELECT expected_qty, counted_qty FROM stock_count_lines WHERE id=?').get(r.lineId) as Record<string, number>;
  assert.deepEqual({ ...line }, { expected_qty: 12500, counted_qty: 12250 });
});

test('un producto por unidad rechaza contar fracciones y no deja nada escrito', async () => {
  const db = withCable();
  const a = adapter(db);
  const k = await openCountOn(a, ids(), 's1', 'e1');
  const lines = () => count(db, 'SELECT COUNT(*) AS n FROM stock_count_lines');
  const moves = () => count(db, 'SELECT COUNT(*) AS n FROM stock_movements');
  const [l0, m0] = [lines(), moves()];
  await assert.rejects(recordCountOn(a, ids(), k, 'p1', milli(9500)), /Arroz solo admite unidades enteras/);
  assert.deepEqual([lines(), moves()], [l0, m0]);
});
