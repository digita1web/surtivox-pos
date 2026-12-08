import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS } from '@surtivox/database';
import { SEED_PRODUCTS, seedColombianCatalog, type SeedDatabase } from './seedCatalog.ts';

function testDb(): DatabaseSync {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  for (const migration of MIGRATIONS) db.exec(migration.sql);
  const now = Date.now();
  db.prepare('INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?)')
    .run('s1', 'Tienda', 'COP', 'es-CO', 0, now, now, 'd1');
  return db;
}

function adapter(db: DatabaseSync): SeedDatabase {
  return {
    getFirstAsync: async (sql: string, params: readonly (string | number | null)[] = []) => db.prepare(sql).get(...params) ?? null,
    runAsync: async (sql: string, params: readonly (string | number | null)[] = []) => {
      db.prepare(sql).run(...params);
      return {};
    },
    withTransactionAsync: async (task: () => Promise<void>) => {
      db.exec('BEGIN');
      try {
        await task();
        db.exec('COMMIT');
      } catch (e) {
        db.exec('ROLLBACK');
        throw e;
      }
    },
  } as unknown as SeedDatabase;
}

test('seed inserts the full catalog once and skips duplicates', async () => {
  const db = testDb();
  const seedDb = adapter(db);
  let sequence = 0;
  const ids = { newId: () => `id-${++sequence}`, deviceId: 'd1' };

  const first = await seedColombianCatalog(seedDb, 's1', ids);
  assert.equal(SEED_PRODUCTS.length, 100);
  assert.equal(first.inserted, 100);
  assert.equal(first.skipped, 0);

  const second = await seedColombianCatalog(seedDb, 's1', ids);
  assert.equal(second.inserted, 0);
  assert.equal(second.skipped, 100);

  const products = db.prepare('SELECT COUNT(*) AS c FROM products WHERE store_id=?').get('s1') as { c: number };
  assert.equal(products.c, 100);

  const categories = db.prepare('SELECT COUNT(*) AS c FROM categories WHERE store_id=?').get('s1') as { c: number };
  assert.equal(categories.c, new Set(SEED_PRODUCTS.map((p) => p.category)).size);

  const expectedStock = SEED_PRODUCTS.reduce((sum, p) => sum + p.stock * 1000, 0);
  const stock = db.prepare('SELECT COALESCE(SUM(quantity_delta),0) AS total FROM stock_movements WHERE store_id=?').get('s1') as { total: number };
  assert.equal(stock.total, expectedStock);

  const price = (name: string) => (db.prepare('SELECT selling_price FROM products WHERE store_id=? AND name=?').get('s1', name) as { selling_price: number }).selling_price;
  assert.equal(price('Arroz Diana 500 g'), 2500);
  assert.notEqual(price('Arroz Diana 500 g'), 250000);
  assert.equal(price('Papas Margarita Pollo 105 g'), 3500);
  assert.equal(price('Gaseosa Coca-Cola 400 ml'), 3000);
  assert.equal(price('Cigarrillos Marlboro Rojo'), 12000);
  assert.equal(price('Chocolatina Jet'), 2000);
  assert.equal(price('Agua Cristal 600 ml'), 1500);
  assert.equal(price('Papas Margarita Natural 105 g'), 3500);
  assert.equal(price('Gaseosa Sprite 400 ml'), 3000);
  assert.equal(price('Galletas Oreo 6 unidades'), 4000);
  assert.equal(price('Pañales 30 unidades'), 18000);
  assert.equal(price('Fórmula infantil 400 g'), 25000);
});


test('el stock de arranque queda en milésimas y las unidades medidas admiten fracciones', async () => {
  const db = testDb();
  const seedDb = adapter(db);
  let sequence = 0;
  await seedColombianCatalog(seedDb, 's1', { newId: () => `id-${++sequence}`, deviceId: 'd1' });
  const stockOf = (name: string) => Number((db.prepare('SELECT COALESCE(SUM(sm.quantity_delta),0) AS n FROM stock_movements sm JOIN products p ON p.id = sm.product_id WHERE p.name=?').get(name) as { n: number }).n);
  const arroz = SEED_PRODUCTS.find((p) => p.name === 'Arroz Diana 500 g')!;
  assert.equal(stockOf(arroz.name), arroz.stock * 1000);
  const allows = (name: string) => (db.prepare('SELECT COALESCE(u.allow_fraction,0) AS a FROM products p LEFT JOIN units u ON u.id = p.unit WHERE p.name=?').get(name) as { a: number }).a;
  assert.equal(allows('Arroz Diana por Libra'), 1);
  assert.equal(allows('Arroz Diana 500 g'), 0);
  const unknown = SEED_PRODUCTS.filter((p) => !db.prepare('SELECT 1 FROM units WHERE id=?').get(p.unit));
  assert.deepEqual(unknown.map((p) => p.unit), []);
});
