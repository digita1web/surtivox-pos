import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asMinor } from '@surtivox/pos-core';
import { createProductOn, updateProductFieldsOn } from './productOps.ts';
import { unitAllowsFraction } from './quantityGuard.ts';
import { adapter, all, countOf, makeIds, memoryDb, milli, one, stockMilliOf, u } from './moneyKit.test.ts';

const base = { storeId: 's1', sellingPrice: asMinor(2500), costPrice: asMinor(1800), taxBps: 0 };

test('un producto nuevo guarda el stock inicial y el umbral en milésimas', async () => {
  const db = memoryDb();
  const id = await createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', openingStock: u(10), lowStockThreshold: u(5) });
  assert.equal(stockMilliOf(db, id), 10000);
  const p = one<{ unit: string; low_stock_threshold: number; track_inventory: number }>(db, 'SELECT unit, low_stock_threshold, track_inventory FROM products WHERE id=?', id);
  assert.deepEqual({ ...p }, { unit: 'unit', low_stock_threshold: 5000, track_inventory: 1 });
  const m = one<{ type: string; reference_type: string; quantity_delta: number }>(db, 'SELECT type, reference_type, quantity_delta FROM stock_movements WHERE product_id=?', id);
  assert.deepEqual({ ...m }, { type: 'opening_stock', reference_type: 'opening', quantity_delta: 10000 });
});

test('un producto en metros acepta stock inicial y umbral fraccionarios', async () => {
  const db = memoryDb();
  const id = await createProductOn(adapter(db), makeIds(), { ...base, name: 'Cable', unit: 'm', openingStock: milli(12500), lowStockThreshold: milli(2500) });
  assert.equal(stockMilliOf(db, id), 12500);
  assert.equal(one<{ low_stock_threshold: number }>(db, 'SELECT low_stock_threshold FROM products WHERE id=?', id).low_stock_threshold, 2500);
});

test('sin stock inicial no se crea movimiento y el umbral puede faltar', async () => {
  const db = memoryDb();
  const id = await createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', openingStock: u(0), lowStockThreshold: null });
  assert.equal(countOf(db, 'stock_movements'), 2);
  assert.equal(one<{ low_stock_threshold: number | null }>(db, 'SELECT low_stock_threshold FROM products WHERE id=?', id).low_stock_threshold, null);
});

test('un producto por unidad rechaza stock o umbral fraccionarios y no crea nada', async () => {
  const db = memoryDb();
  const antes = [countOf(db, 'products'), countOf(db, 'stock_movements')];
  await assert.rejects(createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', openingStock: milli(2500), lowStockThreshold: null }), /Pila solo admite unidades enteras/);
  await assert.rejects(createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', openingStock: u(3), lowStockThreshold: milli(500) }), /Pila solo admite unidades enteras/);
  await assert.rejects(createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', unit: 'bolsa', openingStock: milli(500), lowStockThreshold: null }), /solo admite unidades enteras/);
  assert.deepEqual([countOf(db, 'products'), countOf(db, 'stock_movements')], antes);
});

test('un producto sin unidad usa unit y una cantidad inválida se rechaza', async () => {
  const db = memoryDb();
  const id = await createProductOn(adapter(db), makeIds(), { ...base, name: 'Pila', unit: '  ', openingStock: u(1), lowStockThreshold: null });
  assert.equal(one<{ unit: string }>(db, 'SELECT unit FROM products WHERE id=?', id).unit, 'unit');
  await assert.rejects(createProductOn(adapter(db), makeIds(), { ...base, name: 'X', unit: 'm', openingStock: milli(-5), lowStockThreshold: null }), /no es válida|al menos/);
});

test('unitAllowsFraction lee el catálogo, distingue mayúsculas y rechaza lo desconocido', async () => {
  const db = memoryDb();
  const a = adapter(db);
  for (const medida of ['kg', 'g', 'L', 'ml', 'lb', 'm', 'cm', 'gal']) assert.equal(await unitAllowsFraction(a, medida), true, medida);
  for (const conteo of ['unit', 'pcs', 'pack', 'box', 'dozen', 'bulto', 'bottle', 'bolsa', '', 'l']) assert.equal(await unitAllowsFraction(a, conteo), false, conteo);
});

test('actualizar un producto guarda el umbral en milésimas y lo omitido no se toca', async () => {
  const db = memoryDb();
  const a = adapter(db);
  const id = await createProductOn(a, makeIds(), { ...base, name: 'Cable', unit: 'm', openingStock: u(1), lowStockThreshold: null });
  await updateProductFieldsOn(a, { id, name: 'Cable 12', sellingPrice: asMinor(2600), costPrice: asMinor(1900), taxBps: 0, lowStockThreshold: milli(2500) }, 5);
  const p = one<{ name: string; selling_price: number; low_stock_threshold: number; unit: string; version: number }>(db, 'SELECT name, selling_price, low_stock_threshold, unit, version FROM products WHERE id=?', id);
  assert.deepEqual({ ...p }, { name: 'Cable 12', selling_price: 2600, low_stock_threshold: 2500, unit: 'm', version: 2 });
  await updateProductFieldsOn(a, { id, name: 'Cable 12', sellingPrice: asMinor(2600), costPrice: asMinor(1900), taxBps: 0 }, 6);
  assert.equal(one<{ low_stock_threshold: number }>(db, 'SELECT low_stock_threshold FROM products WHERE id=?', id).low_stock_threshold, 2500);
});

test('al actualizar, la unidad vigente decide si el umbral puede ser fraccionario', async () => {
  const db = memoryDb();
  const a = adapter(db);
  const ids = makeIds();
  const cable = await createProductOn(a, ids, { ...base, name: 'Cable', unit: 'm', openingStock: u(1), lowStockThreshold: null });
  const pila = await createProductOn(a, ids, { ...base, name: 'Pila', openingStock: u(1), lowStockThreshold: null });
  const edit = (id: string, extra: Record<string, unknown>) => ({ id, name: 'X', sellingPrice: asMinor(1), costPrice: asMinor(0), taxBps: 0, ...extra });
  await assert.doesNotReject(updateProductFieldsOn(a, edit(cable, { lowStockThreshold: milli(500) }), 5));
  await assert.rejects(updateProductFieldsOn(a, edit(pila, { lowStockThreshold: milli(500) }), 5), /solo admite unidades enteras/);
  await assert.doesNotReject(updateProductFieldsOn(a, edit(pila, { unit: 'kg', lowStockThreshold: milli(500) }), 5));
  await assert.rejects(updateProductFieldsOn(a, edit(cable, { unit: 'unit', lowStockThreshold: milli(500) }), 5), /solo admite unidades enteras/);
  assert.deepEqual(all(db, 'SELECT id, low_stock_threshold AS t FROM products WHERE id IN (?,?) ORDER BY name', cable, pila).map((r) => ({ ...r })).map((r) => r.t), [500, 500]);
});
