import { test } from 'node:test';
import assert from 'node:assert/strict';
import { showQty, unitsPhrase } from './qtyText.ts';

test('showQty muestra enteros sin decimales y fracciones con coma', () => {
  assert.equal(showQty(3000), '3');
  assert.equal(showQty(1500), '1,5');
  assert.equal(showQty(250), '0,25');
  assert.equal(showQty(0), '0');
  assert.equal(showQty(-2500), '-2,5');
});

test('unitsPhrase pone singular solo cuando la cantidad es exactamente uno', () => {
  assert.equal(unitsPhrase(1000, 'artículo', 'artículos'), '1 artículo');
  assert.equal(unitsPhrase(3000, 'artículo', 'artículos'), '3 artículos');
  assert.equal(unitsPhrase(1500, 'artículo', 'artículos'), '1,5 artículos');
  assert.equal(unitsPhrase(0, 'artículo', 'artículos'), '0 artículos');
});
