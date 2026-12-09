import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PRODUCT_SELECT } from './productSelect.ts';
import { NOW, all, memoryDb } from './moneyKit.test.ts';

function setup() {
  const db = memoryDb();
  const add = db.prepare("INSERT INTO products (id,store_id,name,cost_price,selling_price,unit,track_inventory,low_stock_threshold,created_at,updated_at,device_id) VALUES (?,?,?,?,?,?,?,?,?,?,'d1')");
  add.run('p4', 's1', 'Cable', 1800, 2500, 'm', 1, 2500, NOW, NOW);
  add.run('p5', 's1', 'Bolsa de tornillos', 100, 300, 'bolsa', 1, null, NOW, NOW);
  db.prepare("INSERT INTO stock_movements (id,store_id,product_id,type,quantity_delta,created_at,device_id) VALUES ('m4','s1','p4','opening_stock',12500,0,'d1')").run();
  return db;
}

const porId = (rows: Record<string, unknown>[], id: string) => rows.find((r) => r.id === id)!;

test('la consulta de productos trae el stock en milésimas y la bandera de fracción de su unidad', () => {
  const rows = all<Record<string, unknown>>(setup(), `${PRODUCT_SELECT} WHERE p.store_id='s1' ORDER BY p.id`);
  const cable = porId(rows, 'p4');
  assert.equal(cable.stock, 12500);
  assert.equal(cable.allow_fraction, 1);
  assert.equal(cable.low_stock_threshold, 2500);
  assert.equal(cable.unit, 'm');
});

test('una unidad que se cuenta o desconocida no admite fracciones', () => {
  const rows = all<Record<string, unknown>>(setup(), `${PRODUCT_SELECT} WHERE p.store_id='s1' ORDER BY p.id`);
  assert.equal(porId(rows, 'p1').allow_fraction, 0);
  assert.equal(porId(rows, 'p5').allow_fraction, 0);
  assert.equal(porId(rows, 'p5').stock, 0);
});

test('la consulta no duplica productos aunque la unidad exista en el catálogo', () => {
  const db = setup();
  const sin = all<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM products WHERE store_id=\'s1\'')[0]!.n;
  assert.equal(all(db, `${PRODUCT_SELECT} WHERE p.store_id='s1'`).length, sin);
});


test('las cuatro formas en que repos.ts compone la consulta son SQL válido y traen la bandera', () => {
  const db = setup();
  db.prepare("INSERT INTO product_review (product_id, created_at) VALUES ('p4', 5)").run();
  const sale = db.prepare("INSERT INTO sales (id,store_id,invoice_no,status,subtotal,grand_total,sold_at,created_at,updated_at,device_id) VALUES ('sa1','s1','INV-0001','completed',2500,2500,10,10,10,'d1')");
  sale.run();
  db.prepare("INSERT INTO sale_items (id,sale_id,product_id,product_name_snapshot,unit_price,quantity,line_total,created_at,device_id) VALUES ('it1','sa1','p4','Cable',2500,1000,2500,10,'d1')").run();
  const lista = all<Record<string, unknown>>(db, `${PRODUCT_SELECT}
     WHERE p.store_id = 's1' AND p.active = 1 AND p.deleted_at IS NULL
     ORDER BY p.name`);
  assert.ok(lista.length >= 4);
  const porRevisar = all<Record<string, unknown>>(db, `${PRODUCT_SELECT}
     JOIN product_review pr ON pr.product_id = p.id
     WHERE p.store_id = 's1' AND p.active = 1 AND p.deleted_at IS NULL
     ORDER BY pr.created_at DESC, p.name`);
  assert.deepEqual(porRevisar.map((r) => ({ id: r.id, allow: r.allow_fraction })), [{ id: 'p4', allow: 1 }]);
  db.prepare("UPDATE products SET barcode='7701' WHERE id='p4'").run();
  const porCodigo = all<Record<string, unknown>>(db, `${PRODUCT_SELECT}
       WHERE p.store_id = 's1' AND p.barcode = '7701' AND p.active = 1 AND p.deleted_at IS NULL
       LIMIT 1`);
  assert.equal(porCodigo.length, 1);
  assert.equal(porCodigo[0]!.stock, 12500);
  const recientes = all<Record<string, unknown>>(db, `${PRODUCT_SELECT}
     JOIN (
       SELECT si.product_id, MAX(s.sold_at) AS last_sold
       FROM sale_items si JOIN sales s ON s.id = si.sale_id
       WHERE si.product_id IS NOT NULL AND s.status='completed'
       GROUP BY si.product_id
       ORDER BY last_sold DESC LIMIT 6
     ) r ON r.product_id = p.id
     WHERE p.store_id = 's1' AND p.active = 1 AND p.deleted_at IS NULL
     ORDER BY r.last_sold DESC`);
  assert.deepEqual(recientes.map((r) => ({ id: r.id, allow: r.allow_fraction })), [{ id: 'p4', allow: 1 }]);
});
