import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, runMigrations, type SqlExecutor } from '../src/index.ts';

type Row = Record<string, unknown>;
type Param = string | number | null;

const adapter = (db: DatabaseSync): SqlExecutor => ({
  exec: async (s) => { db.exec(s); },
  select: async <T>(s: string) => db.prepare(s).all() as T[],
});

const BEFORE = MIGRATIONS.filter((m) => m.id < '0014');

function insert(db: DatabaseSync, table: string, row: Row) {
  const cols = Object.keys(row);
  db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(...(Object.values(row) as Param[]));
}

const base = { created_at: 0, updated_at: 0, device_id: 'd1' };

async function dbBeforeMigration(): Promise<DatabaseSync> {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON;');
  await runMigrations(adapter(db), BEFORE);
  insert(db, 'stores', { id: 's1', name: 'Ferretería', currency_code: 'COP', currency_locale: 'es-CO', ...base });
  insert(db, 'products', { id: 'p1', store_id: 's1', name: 'Arroz', selling_price: 2000, unit: 'unit', low_stock_threshold: 5, ...base });
  insert(db, 'products', { id: 'p2', store_id: 's1', name: 'Cable', selling_price: 2500, unit: 'm', low_stock_threshold: null, ...base });
  insert(db, 'products', { id: 'p3', store_id: 's1', name: 'Tornillos', selling_price: 500, unit: 'bolsa', low_stock_threshold: 20, ...base });
  insert(db, 'sales', { id: 'sa1', store_id: 's1', invoice_no: 'INV-0001', subtotal: 4000, grand_total: 4000, sold_at: 1, ...base });
  insert(db, 'sale_items', { id: 'it1', sale_id: 'sa1', product_id: 'p1', product_name_snapshot: 'Arroz', unit_price: 2000, quantity: 2, line_total: 4000, created_at: 0, device_id: 'd1' });
  insert(db, 'sales', { id: 'sa2', store_id: 's1', invoice_no: 'INV-0002', subtotal: 1500, grand_total: 1500, sold_at: 2, ...base });
  insert(db, 'sale_items', { id: 'it2', sale_id: 'sa2', product_id: 'p3', product_name_snapshot: 'Tornillos', unit_price: 500, quantity: 3, line_total: 1500, created_at: 0, device_id: 'd1' });
  insert(db, 'returns', { id: 'r1', store_id: 's1', sale_id: 'sa1', refund_method: 'cash', subtotal: 2000, grand_total: 2000, ...base });
  insert(db, 'return_items', { id: 'ri1', return_id: 'r1', sale_item_id: 'it1', product_name_snapshot: 'Arroz', unit_price: 2000, quantity: 1, line_total: 2000, created_at: 0, device_id: 'd1' });
  insert(db, 'suppliers', { id: 'su1', store_id: 's1', name: 'Proveedor', ...base });
  insert(db, 'purchases', { id: 'pu1', store_id: 's1', reference_no: 'C-1', total: 50000, purchased_at: 1, ...base });
  insert(db, 'purchase_items', { id: 'pi1', purchase_id: 'pu1', product_id: 'p1', product_name_snapshot: 'Arroz', unit_cost: 1000, quantity: 50, line_total: 50000, created_at: 0, device_id: 'd1' });
  insert(db, 'stock_counts', { id: 'c1', store_id: 's1', started_at: 1, ...base });
  insert(db, 'stock_count_lines', { id: 'cl1', count_id: 'c1', product_id: 'p1', product_name_snapshot: 'Arroz', expected_qty: 95, counted_qty: 90, created_at: 0, device_id: 'd1' });
  const move = (id: string, product: string, type: string, delta: number) =>
    insert(db, 'stock_movements', { id, store_id: 's1', product_id: product, type, quantity_delta: delta, created_at: 0, device_id: 'd1' });
  move('m1', 'p1', 'opening_stock', 100);
  move('m2', 'p1', 'sale', -2);
  move('m3', 'p1', 'purchase', 50);
  move('m4', 'p1', 'sale_return', 1);
  move('m5', 'p1', 'adjustment', -3);
  move('m6', 'p2', 'opening_stock', 40);
  move('m7', 'p3', 'opening_stock', 7);
  return db;
}

const all = (db: DatabaseSync, sql: string): Row[] => db.prepare(sql).all().map((r) => ({ ...r }));
const stock = (db: DatabaseSync) => all(db, 'SELECT product_id, SUM(quantity_delta) AS s FROM stock_movements GROUP BY product_id ORDER BY product_id');

test('0014 multiplica por 1000 el stock de cada producto', async () => {
  const db = await dbBeforeMigration();
  const antes = stock(db);
  assert.deepEqual(antes.map((r) => r.s), [146, 40, 7]);
  await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(stock(db).map((r) => r.s), antes.map((r) => Number(r.s) * 1000));
});

test('0014 multiplica por 1000 cada columna de cantidad, fila por fila', async () => {
  const db = await dbBeforeMigration();
  const tablas: [string, string][] = [
    ['sale_items', 'quantity'], ['stock_movements', 'quantity_delta'], ['return_items', 'quantity'],
    ['purchase_items', 'quantity'], ['stock_count_lines', 'expected_qty'], ['stock_count_lines', 'counted_qty'],
  ];
  const antes = tablas.map(([t, c]) => all(db, `SELECT id, ${c} AS v FROM ${t} ORDER BY id`));
  await runMigrations(adapter(db), MIGRATIONS);
  tablas.forEach(([t, c], i) => {
    const despues = all(db, `SELECT id, ${c} AS v FROM ${t} ORDER BY id`);
    assert.deepEqual(despues, antes[i]!.map((r) => ({ id: r.id, v: Number(r.v) * 1000 })), `${t}.${c}`);
  });
});

test('0014 multiplica el umbral de stock bajo y respeta los nulos', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(all(db, 'SELECT id, low_stock_threshold AS v FROM products ORDER BY id'), [
    { id: 'p1', v: 5000 }, { id: 'p2', v: null }, { id: 'p3', v: 20000 },
  ]);
});

test('0014 no cambia ningún importe de dinero', async () => {
  const db = await dbBeforeMigration();
  const consulta = [
    'SELECT id, unit_price, line_total FROM sale_items ORDER BY id',
    'SELECT id, subtotal, grand_total FROM sales ORDER BY id',
    'SELECT id, unit_price, line_total FROM return_items ORDER BY id',
    'SELECT id, unit_cost, line_total FROM purchase_items ORDER BY id',
    'SELECT id, total FROM purchases ORDER BY id',
    'SELECT id, selling_price, cost_price FROM products ORDER BY id',
    'SELECT id, unit_cost FROM stock_count_lines ORDER BY id',
  ];
  const antes = consulta.map((q) => all(db, q));
  await runMigrations(adapter(db), MIGRATIONS);
  consulta.forEach((q, i) => assert.deepEqual(all(db, q), antes[i], q));
});

test('0014 no cambia unit de los productos, ni el texto libre', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(all(db, 'SELECT id, unit FROM products ORDER BY id'), [
    { id: 'p1', unit: 'unit' }, { id: 'p2', unit: 'm' }, { id: 'p3', unit: 'bolsa' },
  ]);
});

test('0014 es idempotente: aplicarla otra vez no vuelve a multiplicar', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  const una = stock(db);
  const aplicadas = await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(aplicadas, []);
  assert.deepEqual(stock(db), una);
});

test('0014 deja el catálogo de unidades con la bandera de fracción', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  const unidades = all(db, 'SELECT id, name, symbol, allow_fraction FROM units ORDER BY sort_order');
  assert.deepEqual(unidades.map((u) => u.id), ['unit', 'pcs', 'pack', 'box', 'dozen', 'bulto', 'bottle', 'kg', 'g', 'L', 'ml', 'lb', 'm', 'cm', 'gal']);
  const fraccionables = unidades.filter((u) => u.allow_fraction === 1).map((u) => u.id);
  assert.deepEqual(fraccionables, ['kg', 'g', 'L', 'ml', 'lb', 'm', 'cm', 'gal']);
  for (const u of unidades) assert.ok(String(u.name).length > 0 && String(u.symbol).length > 0, String(u.id));
});

test('el catálogo de unidades se cruza con products.unit y lo desconocido no fracciona', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  const r = all(db, `SELECT p.id, COALESCE(u.allow_fraction, 0) AS fracciona FROM products p LEFT JOIN units u ON u.id = p.unit ORDER BY p.id`);
  assert.deepEqual(r, [{ id: 'p1', fracciona: 0 }, { id: 'p2', fracciona: 1 }, { id: 'p3', fracciona: 0 }]);
});

test('tras 0014 se puede guardar y sumar una cantidad fraccionaria exacta', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  insert(db, 'sales', { id: 'sa3', store_id: 's1', invoice_no: 'INV-0003', subtotal: 3750, grand_total: 3750, sold_at: 3, ...base });
  insert(db, 'sale_items', { id: 'it3', sale_id: 'sa3', product_id: 'p2', product_name_snapshot: 'Cable', unit_price: 2500, quantity: 1500, line_total: 3750, created_at: 0, device_id: 'd1' });
  for (const [i, d] of [-1500, -250, -250, 100].entries()) {
    insert(db, 'stock_movements', { id: `f${i}`, store_id: 's1', product_id: 'p2', type: 'adjustment', quantity_delta: d, created_at: 0, device_id: 'd1' });
  }
  const p2 = stock(db).find((r) => r.product_id === 'p2')!;
  assert.equal(p2.s, 40000 - 1500 - 250 - 250 + 100);
});

test('tras 0014 siguen rechazadas las cantidades cero o negativas en líneas', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  insert(db, 'sales', { id: 'sa4', store_id: 's1', invoice_no: 'INV-0004', subtotal: 0, grand_total: 0, sold_at: 4, ...base });
  for (const q of [0, -1000]) {
    assert.throws(() => insert(db, 'sale_items', { id: `x${q}`, sale_id: 'sa4', product_id: 'p1', product_name_snapshot: 'Arroz', unit_price: 1, quantity: q, line_total: 0, created_at: 0, device_id: 'd1' }), /CHECK/);
  }
});

test('0014 sobre una base vacía no falla y no deja filas de más', async () => {
  const db = new DatabaseSync(':memory:');
  const aplicadas = await runMigrations(adapter(db), MIGRATIONS);
  assert.equal(aplicadas.at(-1), '0014_fractional_quantities');
  assert.equal((all(db, 'SELECT COUNT(*) AS n FROM stock_movements')[0] as { n: number }).n, 0);
  assert.equal((all(db, 'SELECT COUNT(*) AS n FROM units')[0] as { n: number }).n, 15);
});

test('la integridad referencial sigue intacta tras 0014', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  assert.deepEqual(all(db, 'PRAGMA foreign_key_check'), []);
});

test('el catálogo de unidades cubre todas las unidades que la aplicación ofrece hoy', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  const ids = all(db, 'SELECT id FROM units').map((r) => r.id);
  for (const enUso of ['unit', 'pcs', 'pack', 'box', 'dozen', 'kg', 'g', 'L', 'ml', 'lb', 'bulto', 'bottle']) {
    assert.ok(ids.includes(enUso), `falta la unidad ${enUso}`);
  }
});

test('las unidades que se miden (libra, kilo, litro) admiten fracciones y las que se cuentan no', async () => {
  const db = await dbBeforeMigration();
  await runMigrations(adapter(db), MIGRATIONS);
  const flag = (id: string) => (all(db, `SELECT allow_fraction AS a FROM units WHERE id='${id}'`)[0] as { a: number }).a;
  for (const medida of ['kg', 'g', 'L', 'ml', 'lb', 'm', 'cm', 'gal']) assert.equal(flag(medida), 1, medida);
  for (const conteo of ['unit', 'pcs', 'pack', 'box', 'dozen', 'bulto', 'bottle']) assert.equal(flag(conteo), 0, conteo);
});
