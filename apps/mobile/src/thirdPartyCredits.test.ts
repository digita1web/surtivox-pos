import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const root = new URL('../../../', import.meta.url);
const read = (path: string) => readFileSync(new URL(path, root), 'utf8');

const MIT_PACKAGES = [
  '@point-of-sale/receipt-printer-encoder',
  '@point-of-sale/codepage-encoder',
  'canvas-dither',
  'canvas-flatten',
  '@canvas/image-data',
  'resize-image-data',
];

test('la librería de impresión está declarada como dependencia de la app', () => {
  const pkg = JSON.parse(read('apps/mobile/package.json')) as { dependencies: Record<string, string> };
  assert.ok(pkg.dependencies['@point-of-sale/receipt-printer-encoder']);
});

test('cada librería MIT de impresión figura en el archivo de avisos con su versión', () => {
  const avisos = read('LICENSES/THIRD_PARTY_MIT.txt');
  for (const p of MIT_PACKAGES) assert.ok(avisos.includes(p), p);
  assert.match(avisos, /Copyright \(c\) 2024 Niels Leenheer/);
  assert.match(avisos, /Copyright \(c\) 2017 Niels Leenheer/);
  assert.match(avisos, /Permission is hereby granted, free of charge/);
});

test('el archivo de avisos no inventa un titular para las librerías que no lo publican', () => {
  const avisos = read('LICENSES/THIRD_PARTY_MIT.txt');
  const cola = avisos.slice(avisos.indexOf('@canvas/image-data 1.1.0'));
  assert.match(cola, /no publican\s+un archivo de licencia ni un titular/);
  assert.doesNotMatch(cola, /Copyright \(c\)/);
});

test('NOTICE.md acredita a Niels Leenheer y remite al archivo de avisos', () => {
  const notice = read('NOTICE.md');
  assert.match(notice, /Niels Leenheer/);
  assert.match(notice, /receipt-printer-encoder/);
  assert.match(notice, /LICENSES\/THIRD_PARTY_MIT\.txt/);
});

test('la pantalla de licencias acredita la librería de impresión', () => {
  const pantalla = read('apps/mobile/app/licenses.tsx');
  assert.match(pantalla, /Impresión de recibos/);
  assert.match(pantalla, /Niels Leenheer/);
  assert.match(pantalla, /@point-of-sale\/receipt-printer-encoder/);
  assert.match(pantalla, /licencia MIT/);
});
