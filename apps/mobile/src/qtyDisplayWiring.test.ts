import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

interface Sitio {
  archivo: string;
  que: string;
  usa: RegExp;
  noUsa?: RegExp;
}

const SITIOS: Sitio[] = [
  { archivo: 'app/(tabs)/index.tsx', que: 'artículos vendidos hoy', usa: /unitsPhrase\(stats\.itemsSold,/, noUsa: /\{stats\.itemsSold\} \{/ },
  { archivo: 'app/(tabs)/index.tsx', que: 'estado inicial de las estadísticas', usa: /itemsSold: asQty\(0\)/ },
  { archivo: 'app/(tabs)/sales.tsx', que: 'artículos por venta', usa: /unitsPhrase\(item\.item_count,/, noUsa: /\{item\.item_count\} artículo/ },
  { archivo: 'app/purchases.tsx', que: 'artículos por compra', usa: /unitsPhrase\(item\.item_count,/, noUsa: /\{item\.item_count\} artículo/ },
  { archivo: 'app/reports.tsx', que: 'artículos del periodo', usa: /unitsPhrase\(summary\.itemsSold,/, noUsa: /\{summary\.itemsSold\} artículo/ },
  { archivo: 'app/reports.tsx', que: 'cantidad de los más vendidos', usa: /unitsPhrase\(b\.qty,/, noUsa: /\{b\.qty\} vendido/ },
  { archivo: 'app/reports.tsx', que: 'lo que queda en stock bajo', usa: /Quedan \$\{showQty\(p\.stock\)\}/, noUsa: /Quedan \$\{p\.stock\}/ },
  { archivo: 'app/reorder.tsx', que: 'disponibles en la reposición', usa: /showQty\(item\.current_stock\)/, noUsa: /String\(item\.current_stock\)/ },
  { archivo: 'app/new-purchase.tsx', que: 'disponibles al comprar', usa: /showQty\(item\.stock\)/, noUsa: /disponibles \{item\.stock\}/ },
  { archivo: 'app/add-product.tsx', que: 'stock actual del producto', usa: /showQty\(currentStock\)/, noUsa: /\{currentStock \?\? / },
  { archivo: 'app/add-product.tsx', que: 'umbral al editar', usa: /formatQty\(asQty\(p\.low_stock_threshold\)\)/, noUsa: /String\(p\.low_stock_threshold\)/ },
  { archivo: 'app/stock-count.tsx', que: 'esperado y contado', usa: /showQty\(expected\)/, noUsa: /\{expected\}<\/Text>/ },
  { archivo: 'app/stock-count.tsx', que: 'esperado y contado en la lista', usa: /showQty\(item\.expected_qty\)/, noUsa: /Esperado \{item\.expected_qty\}/ },
  { archivo: 'app/stock-count.tsx', que: 'aviso de cambio de stock', usa: /showQty\(r\.expected\)/, noUsa: /de \$\{expected\} a/ },
  { archivo: 'app/sale/[id].tsx', que: 'cantidad y devueltos de la venta', usa: /showQty\(it\.quantity\)/, noUsa: /\{it\.quantity\} ×/ },
  { archivo: 'app/sale/[id].tsx', que: 'tope de la devolución en unidades', usa: /const maxPick = Math\.floor\(remaining \/ 1000\)/, noUsa: /setQty\(it\.id, q \+ 1, remaining\)/ },
  { archivo: 'app/sale/[id].tsx', que: 'vista previa del reembolso en milésimas', usa: /quantity: qtyFromUnits\(quantity\) \}\)\);\n\s+return computeReturnRefunds/ },
  { archivo: 'app/sale/[id].tsx', que: 'el recibo reimpreso lleva el precio unitario', usa: /unitPrice: asMinor\(i\.unit_price\)/ },
  { archivo: 'app/scan.tsx', que: 'comparación de stock al escanear', usa: /product\.stock < qtyFromUnits\(nextQty\)/, noUsa: /product\.stock < nextQty/ },
  { archivo: 'src/pos/CheckoutSheet.tsx', que: 'productos sin stock suficiente', usa: /qtyFromUnits\(it\.quantity\) > it\.product\.stock/, noUsa: /it\.quantity > it\.product\.stock/ },
  { archivo: 'src/pos/ReceiptModal.tsx', que: 'cantidad de cada renglón del recibo', usa: /×\$\{showQty\(l\.quantity\)\}/, noUsa: /×\$\{l\.quantity\}/ },
  { archivo: 'src/pos/QuickSaleModal.tsx', que: 'stock de la venta rápida', usa: /stock: asQty\(Number\.MAX_SAFE_INTEGER\)/ },
  { archivo: 'src/pos/UnknownBarcodeSheet.tsx', que: 'stock del producto rápido', usa: /stock: asQty\(Number\.MAX_SAFE_INTEGER\)/ },
];

for (const s of SITIOS) {
  test(`${s.archivo}: ${s.que}`, () => {
    const src = read(s.archivo);
    assert.match(src, s.usa);
    if (s.noUsa) assert.doesNotMatch(src, s.noUsa);
  });
}

test('el repositorio no vuelve a calcular el stock bajo con 5 sin escalar', () => {
  const src = read('src/repos.ts');
  assert.doesNotMatch(src, /COALESCE\(p\.low_stock_threshold, 5\)/);
  assert.doesNotMatch(src, /DEFAULT_LOW_STOCK = 5;/);
  assert.match(src, /from '\.\/readOps'/);
});

test('repos.ts delega las lecturas en readOps y la consulta de productos en productSelect', () => {
  const src = read('src/repos.ts');
  for (const nombre of ['todayStatsOn', 'listSalesOn', 'bestSellersOn', 'lowStockProductsOn', 'getReorderSuggestionsOn', 'listPurchasesOn', 'salesExportRowsOn']) {
    assert.match(src, new RegExp(`${nombre}\\(`), nombre);
  }
  assert.match(src, /from '\.\/productSelect'/);
  assert.doesNotMatch(src, /SUM\(sm\.quantity_delta\)/);
});
