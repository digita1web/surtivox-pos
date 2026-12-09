import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const home = readFileSync(new URL('../app/(tabs)/index.tsx', import.meta.url), 'utf8');

test('las cifras de Ventas de hoy bajan de línea en vez de salirse de la tarjeta', () => {
  assert.match(home, /todayStats: \{[^}]*flexWrap: 'wrap'/);
  assert.match(home, /todayStat: \{[^}]*flexShrink: 1/);
  assert.match(home, /todayStatTxt: \{[^}]*flexShrink: 1/);
});

test('pedidos y artículos vendidos concuerdan en número', () => {
  assert.match(home, /stats\.orders === 1 \? 'pedido' : 'pedidos'/);
  assert.match(home, /unitsPhrase\(stats\.itemsSold, 'artículo vendido', 'artículos vendidos'\)/);
});

test('los textos de las tarjetas de acción de Inicio no tienen palabras que Android parta a la mitad', () => {
  const hints = [...home.matchAll(/<ActionCard [^>]*hint="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(hints.length >= 3);
  for (const hint of hints) {
    for (const word of hint.split(/\s+/)) assert.ok(word.length <= 10, `"${word}" en "${hint}"`);
  }
});
