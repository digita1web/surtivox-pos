# Diseño: cantidades fraccionarias

Estado: propuesta, sin implementar. Fecha: 8 de diciembre de 2026.

## Para qué

Hoy Surtivox solo vende cantidades enteras. Una ferretería vende cable por metro, tornillos por unidad y cemento por kilo; una tienda de barrio vende queso por peso. Se verificó con una prueba que `computeLine` rechaza 1,5 y 0,5 con `quantity must be a non-negative integer`, y que el stock también se guarda como entero. `0000_init.ts` ya lo anotaba: "las cantidades son enteras; las unidades pesadas o fraccionarias son una migración posterior".

## Decisión propuesta

**La cantidad pasa a ser un entero en milésimas** (1,5 m se guarda como 1500). Es la misma regla que ya sigue el dinero: enteros exactos, sin decimales de punto flotante.

Por qué no decimales (`REAL`): 0,1 + 0,2 no es 0,3 en punto flotante. Con sumas de movimientos de stock, el error se acumula y el inventario deja de cuadrar. Con enteros, `SUM(quantity_delta)` es exacto.

Por qué tres decimales: cubre gramos (1 kg = 1000 g) y milímetros (1 m = 1000 mm). OSPOS usa la misma precisión (`decimal(15,3)`).

## Qué cambia

### Núcleo (`packages/pos-core`, `packages/types`)

- Un tipo de marca `Qty` (entero en milésimas), igual que `Minor`, con funciones para convertir desde y hacia texto con coma decimal (`"1,5"` ⇄ `1500`).
- `computeLine`: acepta `Qty` entero no negativo. El bruto de la línea es `redondeo_mitad_lejos_de_cero(precioUnitario × qty / 1000)`. Para cantidades enteras (múltiplos de 1000) el resultado es exacto, idéntico al de hoy. Para fracciones hay un único punto de redondeo, el de `money.ts`.
- `multiplyByQuantity` se reemplaza por una versión que recibe `Qty`. Hay que revisar `profit.ts`, `suggest.ts` y `suggestReorder.ts`, que también usan cantidades.

### Base de datos (migración nueva `0014`, sin tocar las existentes)

- Se multiplican por 1000 las columnas de cantidad: `sale_items.quantity`, `stock_movements.quantity_delta`, `return_items.quantity`, `purchase_items.quantity`, `stock_count_lines.expected_qty` y `counted_qty`, y `products.low_stock_threshold`.
- Nueva columna `products.allow_fraction` (0 o 1). Si es 0, el producto solo acepta múltiplos de 1000, así que un error de teclado no vende 0,001 de un producto por unidad.
- `products.unit` ya existe como texto libre (`unit` por defecto). Se mantiene; pasa a usarse para mostrar "m", "kg", "caja".

### Aplicación (`apps/mobile`)

- Todas las consultas que suman cantidades (hoy 14 con `SUM(quantity_delta)` o similares) siguen funcionando, pero muestran milésimas: hay que dividir al presentar.
- Pantallas que muestran o editan cantidades (14 archivos, entre ellos `CartBar`, `CheckoutSheet`, `ProductCard`, `ReceiptModal`, `QuickSaleModal`, `reports`, `new-purchase`, `stock-count`, `reorder`).
- Entrada de cantidades con coma decimal (es-CO) y paso configurable por producto.
- Recibos, reportes, CSV, respaldo y restauración.

### Sincronización con la nube

- Sube `SYNC_SCHEMA_VERSION` de 2 a 3. Los dispositivos con una versión anterior no deben subir filas con el significado viejo, o el stock de la nube mezclaría enteros y milésimas.
- Hay que revisar el Worker y su esquema (`schema.sql`, `migrations/`): si guarda cantidades, las existentes se convierten al desplegar.
- Los respaldos JSON antiguos no llevan la escala nueva. La restauración debe reconocer la versión del respaldo y multiplicar por 1000.

## Orden de trabajo (método rojo/verde en cada paso)

1. Tipo `Qty`, conversiones y `computeLine` con pruebas: enteros idénticos a hoy, fracciones, redondeo, límites, entradas inválidas.
2. Migración `0014` con una prueba que parte de la base de `0013` con datos reales de prueba, y comprueba que el stock y los totales de ventas siguen iguales antes y después.
3. Operaciones de escritura (`checkoutOps`, `returnOps`, compras, conteo) con pruebas con `node:sqlite`.
4. Interfaz: entrada y presentación, con pruebas de cableado.
5. Respaldo y restauración, incluida la de respaldos antiguos.
6. Sincronización y Worker: versión de esquema 3.
7. Un solo cambio que toque la base de datos, publicado primero por `preview`.

## Riesgos

- **Es una migración de datos existentes** (ventas y stock reales de las tiendas). `RELEASING.md` lo advierte: volver al APK no deshace una migración ya aplicada. Hay que probarla en `preview` y en el Redmi, con un respaldo hecho antes.
- **Dispositivos mezclados.** Si una tienda sigue en una versión vieja mientras otra se actualiza, la sincronización debe frenar a la vieja, no mezclar escalas.
- **Superficie grande.** Tocar 14 pantallas y 14 consultas aumenta la probabilidad de un descuadre en el stock. Mitiga: una función única de presentación y pruebas de cableado que impidan mostrar milésimas crudas.
- **Redondeo.** Un nuevo punto de redondeo exige una decisión del propietario: redondear por línea o al total.

## Decisiones abiertas del propietario

1. ¿Tres decimales, o dos? Tres cubre gramos y milímetros; dos simplifica.
2. ¿Redondeo por línea (propuesto) o al total de la venta?
3. ¿Qué paso tiene la entrada de cantidades fraccionarias (0,1; 0,5)? Podría depender de la unidad del producto.
4. ¿Se agrega ya el campo de unidad "metro" al catálogo de productos precargados? Es el pendiente 7 de `continuidad.md`.

## Fuera de alcance

- Precios por escala o por cliente, cotizaciones, varias sucursales y facturación electrónica. Son trabajos aparte.
- Impresión térmica y cajón monedero.

## Más adelante: herramientas de pruebas y calidad

- Playwright prueba interfaces web en un navegador real. Servirá cuando exista una versión web o de escritorio; la app actual es de React Native y no se prueba con él.
- SonarQube analiza calidad y seguridad del código. [Inferencia] El servidor autohospedado necesita bastante memoria, así que habría que medirlo antes de instalarlo en este equipo; existe una versión en la nube gratuita para repositorios públicos que conviene evaluar primero.
- Ninguna de las dos se instala sin aprobación, según `AGENTS.md`.
