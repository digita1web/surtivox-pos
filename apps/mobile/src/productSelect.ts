export const PRODUCT_SELECT = `
  SELECT p.id, p.name, p.barcode, p.image_uri, p.selling_price, p.cost_price, p.tax_bps,
         p.track_inventory, p.sku, p.unit, p.category_id, p.low_stock_threshold, c.name AS category_name,
         COALESCE(u.allow_fraction, 0) AS allow_fraction,
         COALESCE((SELECT SUM(sm.quantity_delta) FROM stock_movements sm WHERE sm.product_id = p.id), 0) AS stock
  FROM products p
  LEFT JOIN categories c ON c.id = p.category_id
  LEFT JOIN units u ON u.id = p.unit`;
