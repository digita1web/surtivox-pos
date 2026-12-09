import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, runMigrations, type SqlExecutor } from '../src/index.ts';

/** Adapt node:sqlite's sync API to the runner's async SqlExecutor. */
function adapter(db: DatabaseSync): SqlExecutor {
  return {
    exec: async (sql) => {
      db.exec(sql);
    },
    select: async <T>(sql: string) => db.prepare(sql).all() as T[],
  };
}

function tableNames(db: DatabaseSync): string[] {
  return (
    db.prepare(`SELECT name FROM sqlite_master WHERE type='table' ORDER BY name;`).all() as {
      name: string;
    }[]
  ).map((r) => r.name);
}

test('runMigrations applies all schema migrations in order', async () => {
  const db = new DatabaseSync(':memory:');
  const applied = await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(applied, ['0000_init', '0001_customers', '0002_returns', '0003_suppliers', '0004_staff', '0005_sync', '0006_store_profile', '0007_shops', '0008_market_prices', '0009_barcode_lookups', '0010_local_settings', '0011_catalog_client', '0012_stock_counts', '0013_sync_schema', '0014_fractional_quantities']);

  const tables = tableNames(db);
  for (const t of [
    'stores',
    'categories',
    'products',
    'sales',
    'sale_items',
    'payments',
    'stock_movements',
    'customers',
    'customer_ledger',
    'returns',
    'return_items',
    'suppliers',
    'purchases',
    'purchase_items',
    'staff',
    'app_state',
    'market_prices',
    'barcode_lookups',
    'product_review',
    'local_settings',
    'catalog_outbox',
    'catalog_cache',
    'stock_counts',
    'stock_count_lines',
    'units',
    '_migrations',
  ]) {
    assert.ok(tables.includes(t), `expected table ${t}, got ${tables.join(', ')}`);
  }
});

test('customer balance derives from ledger entries', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  db.exec(`INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id,version)
           VALUES ('s1','Shop','PKR','en-PK',2,0,0,'d1',1);`);
  db.exec(`INSERT INTO customers (id,store_id,name,created_at,updated_at,device_id,version)
           VALUES ('c1','s1','Ali',0,0,'d1',1);`);
  // credit sale +13000, payment -5000  => balance 8000
  db.exec(`INSERT INTO customer_ledger (id,store_id,customer_id,type,amount,created_at,device_id)
           VALUES ('l1','s1','c1','sale',13000,0,'d1'), ('l2','s1','c1','payment',-5000,0,'d1');`);
  const row = db.prepare(`SELECT COALESCE(SUM(amount),0) AS bal FROM customer_ledger WHERE customer_id='c1'`).get() as { bal: number };
  assert.equal(row.bal, 8000);
});

test('runMigrations is idempotent', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  const second = await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(second, []);
});

test('schema enforces money CHECK constraints', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  db.exec(
    `INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id,version)
     VALUES ('s1','Shop','PKR','en-PK',2,0,0,'d1',1);`,
  );
  // negative selling_price must be rejected by CHECK (selling_price >= 0)
  assert.throws(() =>
    db.exec(
      `INSERT INTO products (id,store_id,name,selling_price,created_at,updated_at,device_id,version)
       VALUES ('p1','s1','Bad',-100,0,0,'d1',1);`,
    ),
  );
});

test('0006 adds shop profile + receipt settings with safe defaults', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  db.exec(
    `INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id,version)
     VALUES ('s1','Shop','PKR','en-PK',2,0,0,'d1',1);`,
  );
  const s = db.prepare('SELECT * FROM stores WHERE id = ?').get('s1') as Record<string, unknown>;
  assert.equal(s.receipt_paper, 'a4');
  assert.equal(s.receipt_show_logo, 1);
  assert.equal(s.receipt_show_contact, 1);
  assert.equal(s.receipt_show_staff, 1);
  for (const c of ['logo_uri', 'email', 'website', 'tax_id', 'tagline', 'receipt_footer', 'receipt_terms', 'receipt_accent']) {
    assert.equal(s[c], null, c);
  }
});

test('0009 adds local barcode lookup and product review tables', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);

  db.prepare('INSERT INTO barcode_lookups (barcode,status,name,source,checked_at) VALUES (?,?,?,?,?)')
    .run('7702511000045', 'found', 'Arroz Diana 500 g', 'market', 1000);
  db.prepare('INSERT INTO barcode_lookups (barcode,status,checked_at) VALUES (?,?,?)')
    .run('291104080027', 'not_found', 1000);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM barcode_lookups').get() as { c: number }).c, 2);

  assert.throws(() => db.prepare('INSERT INTO barcode_lookups (barcode,status,checked_at) VALUES (?,?,?)').run('x', 'invalid', 1));
  assert.throws(() => db.prepare('INSERT INTO barcode_lookups (barcode,status,source,checked_at) VALUES (?,?,?,?)').run('y', 'found', 'unknown', 1));

  db.prepare('INSERT INTO product_review (product_id,created_at) VALUES (?,?)').run('p1', 1000);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM product_review').get() as { c: number }).c, 1);
});

test('0010 adds local settings outside sync tables', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  db.prepare('INSERT INTO local_settings (key,value) VALUES (?,?)').run('last_markup_bps', '2500');
  assert.equal((db.prepare('SELECT value FROM local_settings WHERE key=?').get('last_markup_bps') as { value: string }).value, '2500');
  assert.throws(() => db.prepare('INSERT INTO local_settings (key,value) VALUES (?,?)').run('last_markup_bps', '3000'));
});

test('0011 adds local catalog outbox and cache outside sync tables', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS);
  db.prepare('INSERT INTO catalog_outbox (id,barcode,name,created_at) VALUES (?,?,?,?)')
    .run('o1', '7702511000045', 'Arroz Diana', 1000);
  assert.throws(() => db.prepare('INSERT INTO catalog_outbox (id,barcode,name,created_at) VALUES (?,?,?,?)')
    .run('o2', '7702511000045', 'Arroz Diana', 2000));
  db.prepare('INSERT INTO catalog_cache (barcode,name,status,checked_at) VALUES (?,?,?,?)')
    .run('7702511000045', 'Arroz Diana', 'found', 1000);
  assert.throws(() => db.prepare('INSERT INTO catalog_cache (barcode,status,checked_at) VALUES (?,?,?)')
    .run('x', 'invalid', 1000));
});

test('0012 adds stock counts on a database that already has sales and stock', async () => {
  const db = new DatabaseSync(':memory:');
  const before = MIGRATIONS.filter((m) => m.id < '0012');
  await runMigrations(adapter(db), before);
  db.exec(`INSERT INTO stores (id,name,currency_code,currency_locale,currency_decimals,created_at,updated_at,device_id,version)
           VALUES ('s1','Tienda','COP','es-CO',0,0,0,'d1',1);
           INSERT INTO products (id,store_id,name,cost_price,selling_price,track_inventory,created_at,updated_at,device_id,version)
           VALUES ('p1','s1','Arroz',1000,2000,1,0,0,'d1',1);
           INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id)
           VALUES ('m1','s1','p1','opening_stock',10,0,'d1'), ('m2','s1','p1','sale',-3,1,'d1');`);
  const stock = () => (db.prepare(`SELECT SUM(quantity_delta) AS n FROM stock_movements WHERE product_id='p1'`).get() as { n: number }).n;
  assert.equal(stock(), 7);

  assert.deepEqual(await runMigrations(adapter(db), MIGRATIONS.filter((m) => m.id < '0014')), ['0012_stock_counts', '0013_sync_schema']);
  assert.equal(stock(), 7);
  assert.equal((db.prepare('SELECT COUNT(*) AS c FROM stock_counts').get() as { c: number }).c, 0);

  db.exec(`INSERT INTO stock_counts (id,store_id,started_at,created_at,updated_at,device_id) VALUES ('k1','s1',5,5,5,'d1');
           INSERT INTO stock_count_lines (id,count_id,product_id,product_name_snapshot,expected_qty,counted_qty,unit_cost,created_at,device_id)
           VALUES ('l1','k1','p1','Arroz',7,5,1000,5,'d1');`);
  assert.equal((db.prepare(`SELECT status FROM stock_counts WHERE id='k1'`).get() as { status: string }).status, 'open');
  assert.throws(() => db.exec(`UPDATE stock_counts SET status='borrado' WHERE id='k1'`));
  assert.throws(() => db.exec(`INSERT INTO stock_count_lines (id,count_id,product_id,product_name_snapshot,expected_qty,counted_qty,created_at,device_id)
                               VALUES ('l2','k1','p1','Arroz',7,-1,5,'d1')`));
});

test('0013 keeps the sync cursors and marks an upgraded device as schema 1', async () => {
  const db = new DatabaseSync(':memory:');
  await runMigrations(adapter(db), MIGRATIONS.filter((m) => m.id < '0013'));
  db.exec(`UPDATE sync_state SET server_url='https://x', token='T', last_pushed_at=500, last_pulled_at=900 WHERE id=1`);
  await runMigrations(adapter(db), MIGRATIONS);
  const row = db.prepare('SELECT last_pushed_at, last_pulled_at, synced_schema FROM sync_state WHERE id=1').get() as Record<string, number>;
  assert.deepEqual({ ...row }, { last_pushed_at: 500, last_pulled_at: 900, synced_schema: 1 });
});
