import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { csvQtyText, qtyFromCsv } from './csvQty.ts';

test('la exportación escribe la cantidad con punto decimal y sin ceros sobrantes', () => {
  assert.equal(csvQtyText(3000), '3');
  assert.equal(csvQtyText(12500), '12.5');
  assert.equal(csvQtyText(250), '0.25');
  assert.equal(csvQtyText(0), '0');
  assert.equal(csvQtyText(1), '0.001');
});

test('la importación lee punto o coma decimal', () => {
  assert.equal(qtyFromCsv('12.5'), 12500);
  assert.equal(qtyFromCsv('12,5'), 12500);
  assert.equal(qtyFromCsv(' 3 '), 3000);
  assert.equal(qtyFromCsv('0,001'), 1);
});

test('una celda vacía, ilegible o negativa vale cero, como antes', () => {
  for (const malo of ['', '   ', 'abc', '-3', '1,2,3', '1e3']) assert.equal(qtyFromCsv(malo), 0, JSON.stringify(malo));
});

test('exportar y volver a importar devuelve exactamente la misma cantidad', () => {
  for (let q = 0; q <= 20000; q += 37) assert.equal(qtyFromCsv(csvQtyText(q)), q, String(q));
});

test('backup.ts usa estas funciones y ya no escribe cantidades en bruto', () => {
  const src = readFileSync(new URL('./backup.ts', import.meta.url), 'utf8');
  assert.match(src, /csvQtyText\(p\.stock\)/);
  assert.match(src, /csvQtyText\(r\.quantity\)/);
  assert.match(src, /qtyFromCsv\(/);
  assert.doesNotMatch(src, /String\(p\.stock\)/);
  assert.doesNotMatch(src, /String\(r\.quantity\)/);
});

test('la exportación de productos incluye la unidad y la importación la lee', () => {
  const src = readFileSync(new URL('./backup.ts', import.meta.url), 'utf8');
  assert.match(src, /'tax_percent', 'stock', 'unit'\]/);
  assert.match(src, /unit: \['unit'/);
});
