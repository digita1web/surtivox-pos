import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadCatalog } from '../src/catalog.ts';
import { buildPackages, type Manifest } from '../src/package.ts';
import { ROOT } from './fixtures.ts';

const PUBLISHED = new URL('../../landing/catalogo/', import.meta.url);
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex');

test('los paquetes publicados en la landing coinciden con su manifest', () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', PUBLISHED), 'utf8')) as Manifest;
  assert.equal(manifest.license, 'ODbL-1.0');
  assert.ok(manifest.packages.length > 0);
  for (const p of manifest.packages) {
    const raw = readFileSync(new URL(p.file, PUBLISHED));
    assert.equal(raw.length, p.bytes, p.file);
    assert.equal(sha(raw), p.sha256, p.file);
    assert.equal(p.gzip_file, undefined);
  }
});

const CONTENT_TABLES = ['meta', 'categories', 'units', 'sources', 'products', 'barcodes'];

function readContent(file: string | URL) {
  const db = new DatabaseSync(file instanceof URL ? file.pathname : file, { readOnly: true });
  try {
    return CONTENT_TABLES.map((table) => [table, db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all()]);
  } finally {
    db.close();
  }
}

test('lo publicado tiene el mismo contenido que se compila hoy desde data/', async () => {
  const manifest = JSON.parse(readFileSync(new URL('manifest.json', PUBLISHED), 'utf8')) as Manifest;
  const { products, taxonomy } = await loadCatalog(ROOT);
  const dir = mkdtempSync(join(tmpdir(), 'publicado-'));
  try {
    const fresh = buildPackages(dir, products, taxonomy, { catalogVersion: manifest.catalog_version, gzip: false });
    assert.deepEqual(
      fresh.packages.map((p) => [p.id, p.items]),
      manifest.packages.map((p) => [p.id, p.items]),
      'data/ cambió: recompila con node catalog-data/src/cli/build.ts --version=AAAA.MM.DD --out=landing/catalogo --gzip=false',
    );
    for (const p of manifest.packages) {
      assert.deepEqual(readContent(join(dir, p.file)), readContent(new URL(p.file, PUBLISHED)), `${p.file}: el contenido difiere de lo publicado`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
