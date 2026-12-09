import { test } from 'node:test';
import assert from 'node:assert/strict';
import { qtyFromUnits } from '@surtivox/pos-core';
import { stockLabel as label } from './pos/unitLabel.ts';

const stockLabel = (units: number, unit: string | null) => label(qtyFromUnits(Math.abs(units)) * Math.sign(units || 1), unit);

test('las unidades contables concuerdan en número', () => {
  assert.equal(stockLabel(10, 'bottle'), '10 botellas');
  assert.equal(stockLabel(1, 'bottle'), '1 botella');
  assert.equal(stockLabel(0, 'box'), '0 cajas');
  assert.equal(stockLabel(-1, 'pack'), '-1 paquete');
  assert.equal(stockLabel(3, 'pcs'), '3 piezas');
  assert.equal(stockLabel(2, 'dozen'), '2 docenas');
  assert.equal(stockLabel(5, 'bulto'), '5 bultos');
});

test('sin unidad o con "unit" dice disponible o disponibles', () => {
  assert.equal(stockLabel(7, 'unit'), '7 disponibles');
  assert.equal(stockLabel(1, 'unit'), '1 disponible');
  assert.equal(stockLabel(4, null), '4 disponibles');
  assert.equal(stockLabel(4, ''), '4 disponibles');
});

test('las unidades de medida y las desconocidas no cambian', () => {
  assert.equal(stockLabel(3, 'kg'), '3 kg');
  assert.equal(stockLabel(1, 'L'), '1 L');
  assert.equal(stockLabel(2, 'lb'), '2 lb');
  assert.equal(stockLabel(2, 'atado'), '2 atado');
});

test('la tarjeta de producto usa stockLabel y no un texto fijo', async () => {
  const { readFileSync } = await import('node:fs');
  const card = readFileSync(new URL('./pos/ProductCard.tsx', import.meta.url), 'utf8');
  assert.match(card, /stockLabel\(product\.stock, product\.unit\)/);
  assert.doesNotMatch(card, /UNIT_SHORT/);
});


test('las cantidades fraccionarias salen con coma y la unidad', () => {
  assert.equal(label(1500, 'm'), '1,5 m');
  assert.equal(label(2250, 'kg'), '2,25 kg');
  assert.equal(label(500, 'L'), '0,5 L');
  assert.equal(label(12500, 'cm'), '12,5 cm');
  assert.equal(label(3750, 'gal'), '3,75 gal');
});

test('solo exactamente uno va en singular y el metro, el centímetro y el galón son medidas', () => {
  assert.equal(label(1000, 'm'), '1 m');
  assert.equal(label(1000, 'bottle'), '1 botella');
  assert.equal(label(1500, 'bottle'), '1,5 botellas');
  assert.equal(label(1, 'bottle'), '0,001 botellas');
});

test('el stock negativo se muestra con su signo', () => {
  assert.equal(label(-1500, 'm'), '-1,5 m');
  assert.equal(label(-1000, 'pack'), '-1 paquete');
});
