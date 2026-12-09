import type { Migration } from '../runner.ts';

/**
 * Quantities become integers in thousandths of a unit (1,5 m is 1500), so that
 * fractions are exact and stock sums never drift. Every existing quantity is
 * multiplied by 1000. Money columns are untouched.
 *
 * `units` is a fixed reference catalog, not synced. `products.unit` stays free
 * text and is matched against `units.id`; an unknown value behaves as a whole-
 * number unit.
 */
const sql = `
CREATE TABLE units (
  id             TEXT PRIMARY KEY,
  name           TEXT NOT NULL,
  symbol         TEXT NOT NULL,
  allow_fraction INTEGER NOT NULL DEFAULT 0,
  sort_order     INTEGER NOT NULL,
  CHECK (allow_fraction IN (0, 1))
);

INSERT INTO units (id, name, symbol, allow_fraction, sort_order) VALUES
  ('unit',   'Unidad',     'und',    0, 1),
  ('pcs',    'Pieza',      'pza',    0, 2),
  ('pack',   'Paquete',    'paq',    0, 3),
  ('box',    'Caja',       'caja',   0, 4),
  ('dozen',  'Docena',     'doc',    0, 5),
  ('bulto',  'Bulto',      'bulto',  0, 6),
  ('bottle', 'Botella',    'bot',    0, 7),
  ('kg',     'Kilogramo',  'kg',     1, 8),
  ('g',      'Gramo',      'g',      1, 9),
  ('L',      'Litro',      'L',      1, 10),
  ('ml',     'Mililitro',  'ml',     1, 11),
  ('lb',     'Libra',      'lb',     1, 12),
  ('m',      'Metro',      'm',      1, 13),
  ('cm',     'Centímetro', 'cm',     1, 14),
  ('gal',    'Galón',      'gal',    1, 15);

UPDATE sale_items        SET quantity = quantity * 1000;
UPDATE stock_movements   SET quantity_delta = quantity_delta * 1000;
UPDATE return_items      SET quantity = quantity * 1000;
UPDATE purchase_items    SET quantity = quantity * 1000;
UPDATE stock_count_lines SET expected_qty = expected_qty * 1000, counted_qty = counted_qty * 1000;
UPDATE products          SET low_stock_threshold = low_stock_threshold * 1000 WHERE low_stock_threshold IS NOT NULL;
`;

export const migration: Migration = { id: '0014_fractional_quantities', sql };
