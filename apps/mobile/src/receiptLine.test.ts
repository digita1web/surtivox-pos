import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { asMinor, asQty } from '@surtivox/pos-core';
import { receiptLineParts } from './receiptLine.ts';

const money = (m: number) => `$${String(m).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;

test('una línea entera muestra la cantidad sin decimales y el precio unitario real', () => {
  const p = receiptLineParts({ quantity: asQty(3000), unitPrice: asMinor(2000), lineTotal: asMinor(6000) }, money);
  assert.deepEqual(p, { qty: '3', unit: '$2.000' });
});

test('una línea fraccionaria muestra la coma decimal y no deriva el precio del total', () => {
  const p = receiptLineParts({ quantity: asQty(1500), unitPrice: asMinor(3), lineTotal: asMinor(5) }, money);
  assert.deepEqual(p, { qty: '1,5', unit: '$3' });
});

test('el precio unitario sale del dato de la venta aunque el total esté redondeado', () => {
  const p = receiptLineParts({ quantity: asQty(250), unitPrice: asMinor(4000), lineTotal: asMinor(1000) }, money);
  assert.equal(p.unit, '$4.000');
  assert.equal(p.qty, '0,25');
});

test('una cantidad cero no rompe: no hay división', () => {
  assert.doesNotThrow(() => receiptLineParts({ quantity: asQty(0), unitPrice: asMinor(100), lineTotal: asMinor(0) }, money));
});

test('print.ts usa receiptLineParts y ya no calcula el precio dividiendo el total entre la cantidad', () => {
  const src = readFileSync(new URL('./print.ts', import.meta.url), 'utf8');
  assert.match(src, /receiptLineParts\(/);
  assert.doesNotMatch(src, /Math\.round\(l\.lineTotal \/ l\.quantity\)/);
  assert.doesNotMatch(src, /\$\{l\.quantity\}/);
});
