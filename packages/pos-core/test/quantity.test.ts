import { test } from 'node:test';
import assert from 'node:assert/strict';
import { asMinor } from '@surtivox/types';
import {
  asQty,
  formatQty,
  isWholeQty,
  multiplyByQty,
  parseQty,
  qtyFromUnits,
  QTY_SCALE,
} from '../src/quantity.ts';

test('QTY_SCALE son tres decimales', () => {
  assert.equal(QTY_SCALE, 1000);
});

test('qtyFromUnits convierte unidades enteras a milésimas', () => {
  assert.equal(qtyFromUnits(0), 0);
  assert.equal(qtyFromUnits(3), 3000);
  assert.equal(qtyFromUnits(250), 250000);
});

test('qtyFromUnits rechaza fracciones, negativos y valores inseguros', () => {
  assert.throws(() => qtyFromUnits(1.5), RangeError);
  assert.throws(() => qtyFromUnits(-1), RangeError);
  assert.throws(() => qtyFromUnits(Number.MAX_SAFE_INTEGER), RangeError);
  assert.throws(() => qtyFromUnits(Number.NaN), RangeError);
});

test('parseQty acepta coma o punto decimal', () => {
  assert.equal(parseQty('1,5'), 1500);
  assert.equal(parseQty('1.5'), 1500);
  assert.equal(parseQty('2'), 2000);
  assert.equal(parseQty('0,25'), 250);
  assert.equal(parseQty('0,001'), 1);
  assert.equal(parseQty(' 12,750 '), 12750);
  assert.equal(parseQty(',5'), 500);
});

test('parseQty devuelve null para entradas inválidas', () => {
  for (const bad of ['', ' ', 'abc', '1,2,3', '1.2.3', '-1', '1,5e3', '1,0005', '1 000', '1,', '--', '1.000,5']) {
    assert.equal(parseQty(bad), null, JSON.stringify(bad));
  }
});

test('formatQty quita ceros finales y usa coma', () => {
  assert.equal(formatQty(asQty(1500)), '1,5');
  assert.equal(formatQty(asQty(1000)), '1');
  assert.equal(formatQty(asQty(250)), '0,25');
  assert.equal(formatQty(asQty(1)), '0,001');
  assert.equal(formatQty(asQty(0)), '0');
  assert.equal(formatQty(asQty(12750)), '12,75');
});

test('formatQty acepta otro separador decimal', () => {
  assert.equal(formatQty(asQty(1500), '.'), '1.5');
});

test('parseQty y formatQty son inversos para cualquier milésima', () => {
  for (let q = 0; q <= 5000; q += 7) {
    assert.equal(parseQty(formatQty(asQty(q))), q, String(q));
  }
});

test('isWholeQty distingue enteros de fracciones', () => {
  assert.equal(isWholeQty(asQty(3000)), true);
  assert.equal(isWholeQty(asQty(0)), true);
  assert.equal(isWholeQty(asQty(1500)), false);
  assert.equal(isWholeQty(asQty(1)), false);
});

test('multiplyByQty: cantidad entera es exacta', () => {
  assert.equal(multiplyByQty(asMinor(2500), qtyFromUnits(3)), 7500);
  assert.equal(multiplyByQty(asMinor(0), qtyFromUnits(9)), 0);
});

test('multiplyByQty: fracción exacta no redondea', () => {
  assert.equal(multiplyByQty(asMinor(2500), asQty(1500)), 3750);
  assert.equal(multiplyByQty(asMinor(1000), asQty(250)), 250);
});

test('multiplyByQty redondea mitad lejos de cero', () => {
  assert.equal(multiplyByQty(asMinor(3), asQty(1500)), 5);
  assert.equal(multiplyByQty(asMinor(1), asQty(500)), 1);
  assert.equal(multiplyByQty(asMinor(1), asQty(499)), 0);
  assert.equal(multiplyByQty(asMinor(-3), asQty(1500)), -5);
  assert.equal(multiplyByQty(asMinor(-1), asQty(500)), -1);
});

test('multiplyByQty es exacto aunque el producto supere 2^53', () => {
  const casos = [
    [974_099_413_353, 759_299, '739632710459520'],
    [906_742_105_110, 586_250, '531577559120738'],
    [910_480_276_012, 405_374, '369085031408088'],
    [954_855_893_969, 979_403, '935188727120921'],
  ] as const;
  for (const [a, q, esperado] of casos) {
    assert.ok(BigInt(a) * BigInt(q) > BigInt(Number.MAX_SAFE_INTEGER), `${a} x ${q} no supera 2^53`);
    assert.equal(String(multiplyByQty(asMinor(a), asQty(q))), esperado, `${a} x ${q}`);
  }
});

test('multiplyByQty falla si el resultado no es un entero seguro', () => {
  assert.throws(() => multiplyByQty(asMinor(Number.MAX_SAFE_INTEGER), asQty(2_000_000)), RangeError);
});

test('multiplyByQty rechaza cantidades negativas o no enteras', () => {
  assert.throws(() => multiplyByQty(asMinor(100), asQty(-1)), RangeError);
  assert.throws(() => multiplyByQty(asMinor(100), asQty(1.5)), RangeError);
});
