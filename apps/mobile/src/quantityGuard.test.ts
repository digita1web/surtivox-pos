import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asQty } from '@surtivox/pos-core';
import { allowsFractionOn, assertQtyAllowed } from './quantityGuard.ts';
import { adapter, memoryDb } from './moneyKit.test.ts';

test('una unidad entera acepta cantidades enteras', () => {
  assert.doesNotThrow(() => assertQtyAllowed(asQty(3000), false, 'Arroz'));
});

test('una unidad entera rechaza fracciones con un mensaje claro', () => {
  assert.throws(() => assertQtyAllowed(asQty(1500), false, 'Arroz'), /Arroz solo se vende en unidades enteras/);
  assert.throws(() => assertQtyAllowed(asQty(1), false, 'Arroz'), /Arroz/);
});

test('una unidad fraccionable acepta fracciones', () => {
  assert.doesNotThrow(() => assertQtyAllowed(asQty(1500), true, 'Cable'));
  assert.doesNotThrow(() => assertQtyAllowed(asQty(1), true, 'Cable'));
});

test('ninguna unidad acepta cantidades negativas o no enteras en milésimas', () => {
  for (const allow of [false, true]) {
    assert.throws(() => assertQtyAllowed(asQty(-1000), allow, 'X'), /cantidad/i);
    assert.throws(() => assertQtyAllowed(asQty(1.5), allow, 'X'), /cantidad/i);
    assert.throws(() => assertQtyAllowed(asQty(Number.NaN), allow, 'X'), /cantidad/i);
  }
});

test('allowsFractionOn lee la bandera del catálogo de unidades', async () => {
  const db = memoryDb();
  db.exec("UPDATE products SET unit='m' WHERE id='p1'; UPDATE products SET unit='bolsa' WHERE id='p3'");
  const a = adapter(db);
  assert.equal(await allowsFractionOn(a, 'p1'), true);
  assert.equal(await allowsFractionOn(a, 'p2'), false);
  assert.equal(await allowsFractionOn(a, 'p3'), false);
  assert.equal(await allowsFractionOn(a, 'no-existe'), false);
});
